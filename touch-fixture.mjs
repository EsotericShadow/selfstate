// Registers his touch body (built from resident.glb, the file the renderer draws) for Node tests.
import {readFileSync} from 'node:fs';
import {createTouchBody} from './dist/body-touch.mjs';
import {useTouchBody} from './dist/body-nerves.mjs';
export const touchBody=createTouchBody(readFileSync(new URL('./dist/models/resident.glb',import.meta.url)));
useTouchBody(touchBody);
