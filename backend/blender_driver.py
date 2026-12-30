"""Relay Studio's fixed driver. Launched in a new background Blender process.

Only the source bytes whose digest was approved are compiled. This is an
integrity check, not a Python sandbox. The approved program has user rights.
"""
import hashlib
import math
from pathlib import Path
import sys
import traceback

import bpy
from mathutils import Vector


def phase(name):
    print("\nRELAY_STAGE " + name, flush=True)


def finished(result):
    if "FINISHED" not in result:
        raise RuntimeError("Blender operation was cancelled")


def ensure_camera(scene):
    if scene.camera is not None:
        return
    existing = next((o for o in scene.objects if o.type == 'CAMERA'), None)
    if existing is not None:
        scene.camera = existing
        return
    # Frame the evaluated geometry conservatively in the shorter field of view.
    graph = bpy.context.evaluated_depsgraph_get()
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for instance in graph.object_instances:
        obj = instance.object
        if obj.hide_render or obj.type in {'LIGHT', 'CAMERA', 'ARMATURE', 'EMPTY'}:
            continue
        for corner in obj.bound_box:
            point = instance.matrix_world @ Vector(corner)
            for i, value in enumerate(point):
                lo[i] = min(lo[i], value)
                hi[i] = max(hi[i], value)
    if not all(math.isfinite(x) for x in lo + hi):
        lo, hi = [-1] * 3, [1] * 3
    centre = (Vector(lo) + Vector(hi)) * .5
    radius = max(.01, (Vector(hi) - Vector(lo)).length * .5)
    lens = bpy.data.cameras.new("Relay camera")
    cam = bpy.data.objects.new(lens.name, lens)
    scene.collection.objects.link(cam)
    aspect = scene.render.resolution_x / scene.render.resolution_y
    half_fov = math.atan(lens.sensor_width / (2 * lens.lens * max(aspect, 1)))
    distance = 1.15 * radius / math.sin(half_fov)
    cam.location = centre + distance * Vector((1, -1.5, 1)).normalized()
    cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
    lens.clip_start, lens.clip_end = max(.001, distance * .0001), max(100, distance * 10)
    scene.camera = cam


def configure(scene, renderer, width, height):
    render = scene.render
    # 4.2–4.x used EEVEE_NEXT. In 5.0 Blender restored the previous ID.
    eevee = 'BLENDER_EEVEE_NEXT' if (4, 2) <= bpy.app.version[:2] < (5, 0) else 'BLENDER_EEVEE'
    render.engine = {'Cycles': 'CYCLES', 'EEVEE': eevee, 'Workbench': 'BLENDER_WORKBENCH'}[renderer]
    render.resolution_x, render.resolution_y = int(width), int(height)
    render.resolution_percentage = 100
    render.pixel_aspect_x = render.pixel_aspect_y = 1.0
    render.use_file_extension = True
    render.use_multiview = False
    render.use_border = False
    render.use_placeholder = False
    render.use_overwrite = True


def set_output(render, fmt):
    image = render.image_settings
    if hasattr(image, 'media_type'):
        image.media_type = 'VIDEO' if fmt == 'MP4' else 'IMAGE'
    if fmt == 'MP4':
        # In 5.x FFmpeg is the video backend, no longer an image format.
        if not hasattr(image, 'media_type'):
            image.file_format = 'FFMPEG'
        render.ffmpeg.format = 'MPEG4'
        render.ffmpeg.codec = 'H264'
        render.ffmpeg.constant_rate_factor = 'MEDIUM'
        render.ffmpeg.audio_codec = 'NONE'
        render.filepath = '//movie.mp4'
    else:
        image.file_format = 'OPEN_EXR' if fmt == 'OpenEXR sequence' else 'PNG'
        image.color_depth = '16' if fmt == 'OpenEXR sequence' else '8'
        render.filepath = '//frames/frame_######' if fmt.endswith(' sequence') else '//preview.png'


def main():
    phase('setup')
    checksum, folder, fmt, renderer, width, height = sys.argv[sys.argv.index('--') + 3:]
    root = Path.cwd()
    out = root / folder
    source = root / 'build_scene.py'
    raw = source.read_bytes()
    if hashlib.sha256(raw).hexdigest() != checksum:
        raise RuntimeError("The reviewed source changed")
    if not bpy.app.background:
        raise RuntimeError("Expected a background session")
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    scene = bpy.context.scene
    scene.frame_start = scene.frame_end = 1
    configure(scene, renderer, width, height)
    if renderer == 'Cycles':
        scene.cycles.samples = 64
    phase('script')
    program = compile(raw.decode('utf-8'), str(source), 'exec')
    exec(program, {'__name__': '__main__', '__file__': str(source), 'bpy': bpy})
    phase('save')
    if not out.is_dir() or out.resolve() != out or any(out.iterdir()):
        raise RuntimeError("Expected an empty, regular Blender output folder")
    scene = bpy.context.scene
    if not any(o.type not in {'LIGHT', 'CAMERA', 'ARMATURE'} for o in scene.objects):
        raise RuntimeError("The script did not create an object")
    configure(scene, renderer, width, height)
    scene.frame_set(scene.frame_start)
    ensure_camera(scene)
    render = scene.render
    set_output(render, fmt)
    finished(bpy.ops.wm.save_as_mainfile(filepath=str(out / 'scene.blend'),
                                        check_existing=False, compress=False, relative_remap=False))
    count = 1
    if fmt == 'BLEND':
        phase('preview')
        if renderer == 'Cycles':
            scene.cycles.samples = min(32, scene.cycles.samples)
        finished(bpy.ops.render.render(write_still=True))
    elif fmt in {'GLB', 'FBX'}:
        phase('export')
        if bpy.context.object and bpy.context.object.mode != 'OBJECT':
            finished(bpy.ops.object.mode_set(mode='OBJECT'))
        if fmt == 'GLB':
            finished(bpy.ops.export_scene.gltf(filepath=str(out / 'scene.glb'),
                                               export_format='GLB', check_existing=False))
        else:
            finished(bpy.ops.export_scene.fbx(filepath=str(out / 'scene.fbx'), check_existing=False))
    elif fmt in {'PNG sequence', 'OpenEXR sequence', 'MP4'}:
        movie = fmt == 'MP4'
        phase('movie' if movie else 'frames')
        count = len(range(scene.frame_start, scene.frame_end + 1, scene.frame_step))
        if not count or (movie and count < 2):
            raise ValueError("Check the frame range")
        if not movie:
            (out / 'frames').mkdir()
        finished(bpy.ops.render.render(animation=True))
        if movie:
            # Blender versions can append the frame range, even with one stream.
            candidates = list(out.glob('movie*.mp4'))
            if len(candidates) != 1:
                raise RuntimeError("Expected a single MP4")
            target = out / 'movie.mp4'
            if candidates[0] != target:
                candidates[0].rename(target)
    else:
        raise ValueError("Unknown format")
    print("\nRELAY_COMPLETE " + str(count), flush=True)


try:
    main()
except BaseException as exc:
    line = exc.lineno if isinstance(exc, SyntaxError) else 0
    for frame in traceback.extract_tb(exc.__traceback__):
        if Path(frame.filename).name == 'build_scene.py':
            line = frame.lineno
    print("\nRELAY_FAILURE", type(exc).__name__, line or 0, flush=True)
    # A Python error must always reach --python-exit-code, even SystemExit(0).
    raise RuntimeError("Blender adapter failed") from None
