import sqlite3, json, time, os, threading, secrets
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from hmac import compare_digest
TOKEN=os.environ.get("SELFSTATE_TOKEN")
if not TOKEN: raise RuntimeError("Set SELFSTATE_TOKEN")
db=sqlite3.connect(os.environ.get("SELFSTATE_DB","mind.sqlite"),check_same_thread=False)
lock=threading.RLock()
db.execute("create table if not exists state (id integer primary key, body text)")
db.execute("create table if not exists events (id integer primary key, body text)")
s={"tick":0,"energy":80,"estimate":80,"world":0.5,"error":0,"action":"initialize","paused":False,"self_model":True,"memory":[]}
row=db.execute("select body from state where id=1").fetchone()
if row:s=json.loads(row[0])
def save(event):
    with db:
        db.execute("insert or replace into state values (1,?)",(json.dumps(s),))
        db.execute("insert into events(body) values (?)",(json.dumps(event),))
def step():
    with lock:
        if s["paused"]:return
        s["tick"]+=1
        t=s["tick"]
        s["world"]=0.5+0.4*__import__("math").sin(t/13)
        predicted=s["estimate"] if s["self_model"] else 50
        action="rest" if predicted<35 else "explore"
        before=s["energy"]
        s["energy"]=max(0,min(100,before+(5 if action=="rest" else -2-3*s["world"])))
        s["error"]=abs(predicted-before)
        s["estimate"]=0.7*predicted+0.3*s["energy"]
        s["action"]=action
        save({"tick":t,"action":action,"prediction_error":s["error"]})
def loop():
    while True:
        time.sleep(2)
        step()
class Handler(BaseHTTPRequestHandler):
    def reply(self,status,body,kind="application/json"):
        data=body.encode()
        self.send_response(status);self.send_header("Content-Type",kind);self.send_header("Content-Length",str(len(data)));self.send_header("Cache-Control","no-store");self.end_headers();self.wfile.write(data)
    def auth(self):
        return compare_digest(self.headers.get("Authorization",""),"Bearer "+TOKEN)
    def do_GET(self):
        if self.path=="/":
            return self.reply(200,Path(__file__).with_name("index.html").read_text(),"text/html; charset=utf-8")
        if not self.auth():return self.reply(401,'{"error":"unauthorized"}')
        with lock:
            if self.path=="/state":return self.reply(200,json.dumps(s))
            if self.path=="/events":return self.reply(200,json.dumps([json.loads(x[0]) for x in db.execute("select body from events order by id desc limit 100")]))
        self.reply(404,'{}')
    def do_POST(self):
        if not self.auth():return self.reply(401,'{}')
        try:
            n=int(self.headers.get("Content-Length","0"))
            if not 0<n<=8192:raise ValueError()
            p=json.loads(self.rfile.read(n))
            if not isinstance(p,dict):raise ValueError()
            with lock:
                if self.path=="/control":
                    for k in ("paused","self_model"):
                        if k in p and type(p[k]) is not bool:raise ValueError()
                    for k in ("paused","self_model"):
                        if k in p:s[k]=p[k]
                    save({"control":p,"tick":s["tick"]})
                elif self.path=="/interact":
                    msg=p.get("message")
                    if not isinstance(msg,str) or not 0<len(msg)<=2000:raise ValueError()
                    s["memory"]=(s["memory"]+[{"tick":s["tick"],"message":msg}])[-100:]
                    save({"observation":msg,"tick":s["tick"]})
                else:return self.reply(404,'{}')
                self.reply(200,json.dumps(s))
        except (ValueError,TypeError):self.reply(400,'{"error":"invalid input"}')
if __name__=="__main__":
    threading.Thread(target=loop,daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),Handler).serve_forever()
