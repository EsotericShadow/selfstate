"""Build the Room 01 resident with MPFB2 (MakeHuman for Blender) and export a GLB for the page.

Run: blender-venv/bin/python -I build_resident.py OUT_DIR [SUBDIV]
All MakeHuman assets used are CC0 except the hair (Grump hair by Elvaerwyn, CC-BY); see CREDITS.txt.
"""
import bpy, sys, os, glob, json, importlib

OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].endswith('.py') else '/home/claude/body_out'
SUBDIV = len(sys.argv) > 2 and sys.argv[2] == 'subdiv'
os.makedirs(OUT, exist_ok=True)
MP = 'bl_ext.user_default.mpfb'
import addon_utils
addon_utils.enable(MP, default_set=True, persistent=True)
svc = lambda m, c: getattr(importlib.import_module(f'{MP}.services.{m}'), c)
HS = svc('humanservice', 'HumanService'); TS = svc('targetservice', 'TargetService')
FS = svc('faceservice', 'FaceService'); ES = svc('exportservice', 'ExportService')
HOP = importlib.import_module(f'{MP}.entities.objectproperties').HumanObjectProperties
D = bpy.utils.extension_path_user(MP) + '/data'
TARGET_HEIGHT = 1.82  # body-geometry.mjs ANATOMY.height

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

macro = {"gender": 1.0, "age": 0.554, "muscle": 0.58, "weight": 0.5, "proportions": 0.62, "height": 0.6,
         "cupsize": 0.5, "firmness": 0.5, "race": {"african": 0.05, "asian": 0.05, "caucasian": 0.9}}
body = HS.create_human(macro_detail_dict=macro)

def extent():
    bpy.context.view_layer.update()
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    zs = [v.co.z for v in ev.data.vertices]
    return min(zs), max(zs)

lo, hi = 0.0, 1.0
for _ in range(16):
    mid = (lo + hi) / 2
    HOP.set_value('height', mid, entity_reference=body); TS.reapply_macro_details(body)
    a, b = extent()
    if b - a < TARGET_HEIGHT: lo = mid
    else: hi = mid
a, b = extent()
body.location.z -= a
bpy.context.view_layer.objects.active = body; body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
print('HEIGHT', round(b - a, 4), 'height macro', round(mid, 4))
# Bake his body shape (age, build, height, ancestry mix) into the mesh; only expressions ship as morphs.
TS.bake_targets(body)
print('BAKED, keys left:', len(body.data.shape_keys.key_blocks) if body.data.shape_keys else 0)

HS.add_builtin_rig(body, 'default')
rig = body.parent
print('RIG', rig.name if rig else None, len(rig.data.bones) if rig else 0)

def mhclo(kind, name):
    found = glob.glob(f'{D}/{kind}/{name}/*.mhclo')
    if not found: raise SystemExit(f'missing {kind}/{name}')
    return found[0]

eyes = sorted(os.listdir(f'{D}/eyes')); teeth = sorted(os.listdir(f'{D}/teeth')); tongue = sorted(os.listdir(f'{D}/tongue'))
print('EYES', eyes, 'TEETH', teeth, 'TONGUE', tongue)
parts = [('eyes', 'high-poly' if 'high-poly' in eyes else eyes[0]), ('eyebrows', 'mindfront_eyebrows_02'),
         ('eyelashes', 'mindfront_eyelashes_01'), ('teeth', 'teeth_base' if 'teeth_base' in teeth else teeth[0]),
         ('tongue', tongue[0]), ('hair', os.environ.get('RES_HAIR','elvs_grump_hair'))]
for kind, name in parts:
    HS.add_mhclo_asset(mhclo(kind, name), body, asset_type=kind, subdiv_levels=0, material_type='MAKESKIN')
for name in ['male_casualsuit03', 'shoes01']:
    HS.add_mhclo_asset(mhclo('clothes', name), body, asset_type='Clothes', subdiv_levels=0, material_type='MAKESKIN')
# Eye colour: swap the iris texture on the eye material (brown reads red under warm lamp light).
eye_tex = f"{D}/eyes/materials/{os.environ.get('RES_EYES', 'brownlight')}_eye.png"
for mat in bpy.data.materials:
    if 'high-poly' in mat.name and mat.use_nodes:
        for node in mat.node_tree.nodes:
            if node.type == 'TEX_IMAGE' and node.image:
                node.image = bpy.data.images.load(eye_tex, check_existing=True)
                print('EYES TEXTURE', os.path.basename(eye_tex))
HS.set_character_skin(glob.glob(f"{D}/skins/{os.environ.get('RES_SKIN','young_caucasian_male')}/*.mhmat")[0], body, skin_type='MAKESKIN')

FS.load_targets(body, load_microsoft_visemes=True, load_meta_visemes=False, load_arkit_faceunits=True)
keys = [k.name for k in body.data.shape_keys.key_blocks] if body.data.shape_keys else []
print('SHAPEKEYS', len(keys), keys[:6], '...')

# Bake clothing masks (removes body hidden under clothes) and drop MakeHuman helper geometry.
ES.bake_modifiers_remove_helpers(body, bake_masks=True, bake_subdiv=SUBDIV, remove_helpers=True)

bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/resident.blend')
for o in bpy.data.objects: o.select_set(False)
rig.select_set(True)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes: o.select_set(True)
stats = {o.name: {'verts': len(o.data.vertices), 'faces': len(o.data.polygons), 'shape_keys': len(o.data.shape_keys.key_blocks) if o.data.shape_keys else 0,
                  'materials': [m.name for m in o.data.materials if m]} for o in meshes}
bpy.ops.export_scene.gltf(filepath=f'{OUT}/resident.glb', export_format='GLB', use_selection=True,
                          export_skins=True, export_morph=True, export_morph_normal=False, export_animations=False,
                          export_image_format='WEBP', export_image_quality=88, export_yup=True, export_apply=False, export_try_sparse_sk=True)
json.dump({'height': round(b - a, 4), 'bones': [bn.name for bn in rig.data.bones], 'meshes': stats, 'shape_keys': keys},
          open(f'{OUT}/resident-info.json', 'w'), indent=1)
print('DONE', os.path.getsize(f'{OUT}/resident.glb') // 1024, 'KB')
