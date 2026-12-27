"""
build_robot.py (v2 — sculpted smooth bezel visor, pure-Python PNG textures,
Copyright (c) 2026 ctMaster. All rights reserved.
liquid dark-chrome shading, zero floating parts, flat grounded boots,
readable Pixar-style silhouettes for all 6 NLA animations).

Faithfully modeled from the attached orthographic turnaround sheet (front, side, back):
- Chibi proportions (~1:1 head-to-body ratio, total height = 1.0m, soles strictly at Z = 0.0)
- Pure liquid-smooth dark glossy gunmetal chrome armor + real sculpted visor bezel & panel seams
- Recessed obsidian glass visor with bright glowing cyan rounded-arch OLED eyes + 7 Shape Keys
- Circular glowing cyan ear pod rings, chest arc-reactor core, shoulder discs,
  chest/waist/back slits, forearm stripes, front upper-thigh bars, outer knee rings,
  back calf bars, and outer ankle rings
- Clean Armature with Leg IK + Pole Targets, rigid armor weighting
- 6 seamless ease-in/ease-out NLA animations:
    idle, walk, interact, drag, pick_snow_and_throw, secret_huss
"""

import os
import math
import zlib
import struct
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler
import numpy as np

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
BLEND_PATH = os.path.join(SCRIPT_DIR, "chibi_robot.blend")
GLB_PATH = os.path.join(PROJECT_DIR, "app", "assets", "chibi_robot.glb")

os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)


# ---------------------------------------------------------------------------
# Pure Python PNG writer (100% reliable across all Blender versions!)
# ---------------------------------------------------------------------------
def write_png_rgba(filepath, arr_rgba_float):
    """Writes an (H, W, 4) float [0..1] array (bottom-to-top or top-to-bottom) as 8-bit RGBA PNG."""
    arr = np.clip(arr_rgba_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    # Flip vertically so mathematical y=-1..1 matches standard PNG top-down layout cleanly
    arr = np.flipud(arr)
    h, w, _ = arr.shape
    raw_rows = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw_rows, level=6))
        + chunk(b"IEND", b"")
    )
    with open(filepath, "wb") as f:
        f.write(png_bytes)


def load_packed_image(filepath, colorspace="sRGB"):
    img = bpy.data.images.load(filepath, check_existing=False)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def tileable_noise(res, octaves=(4, 8, 16), weights=(0.50, 0.32, 0.18), seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((res, res), dtype=np.float32)
    y = np.linspace(0, 1, res, endpoint=False)
    x = np.linspace(0, 1, res, endpoint=False)
    yy, xx = np.meshgrid(y, x, indexing="ij")
    for freq, w in zip(octaves, weights):
        grid = rng.random((freq, freq), dtype=np.float32)
        gy, gx = yy * freq, xx * freq
        y0 = np.floor(gy).astype(int) % freq
        x0 = np.floor(gx).astype(int) % freq
        y1 = (y0 + 1) % freq
        x1 = (x0 + 1) % freq
        fy, fx = gy - np.floor(gy), gx - np.floor(gx)
        sy = fy * fy * (3.0 - 2.0 * fy)
        sx = fx * fx * (3.0 - 2.0 * fx)
        top = grid[y0, x0] * (1.0 - sx) + grid[y0, x1] * sx
        bot = grid[y1, x0] * (1.0 - sx) + grid[y1, x1] * sx
        acc += (top * (1.0 - sy) + bot * sy) * w
    mn, mx = acc.min(), acc.max()
    if mx > mn:
        acc = (acc - mn) / (mx - mn)
    return acc


def generate_textures():
    res = 256
    # 1. Silky subtle dark-chrome roughness map (0.18 - 0.25)
    n1 = tileable_noise(res, octaves=(4, 8, 16), weights=(0.55, 0.30, 0.15), seed=7)
    rough = np.clip(0.18 + 0.07 * n1, 0.16, 0.27)
    rgba_r = np.stack([rough, rough, rough, np.ones_like(rough)], axis=-1)
    p_rough = os.path.join(TEX_DIR, "chrome_roughness.png")
    write_png_rgba(p_rough, rgba_r)

    # 2. Radial arc-reactor core glow texture (bright ice-white center -> vivid cyan rim!)
    yy, xx = np.meshgrid(np.linspace(-1, 1, 256), np.linspace(-1, 1, 256), indexing="ij")
    rr = np.sqrt(xx * xx + yy * yy)
    t = np.clip(1.0 - rr, 0.0, 1.0)
    r_ch = np.clip(0.32 + 0.68 * (t ** 1.7), 0.0, 1.0)
    g_ch = np.clip(0.88 + 0.12 * (t ** 0.9), 0.0, 1.0)
    b_ch = np.ones_like(t)
    rgba_core = np.stack([r_ch, g_ch, b_ch, np.ones_like(t)], axis=-1)
    p_core = os.path.join(TEX_DIR, "core_glow.png")
    write_png_rgba(p_core, rgba_core)

    # 3. OLED glowing eye gradient texture (vivid ice-cyan with soft luminous center!)
    eyy, exx = np.meshgrid(np.linspace(-1, 1, 256), np.linspace(-1, 1, 256), indexing="ij")
    er = np.sqrt((exx * 0.86) ** 2 + (eyy * 0.96) ** 2)
    et = np.clip(1.0 - er * 0.72, 0.0, 1.0)
    er_c = np.clip(0.38 + 0.60 * (et ** 1.6), 0.0, 1.0)
    eg_c = np.clip(0.90 + 0.10 * et, 0.0, 1.0)
    eb_c = np.ones_like(et)
    rgba_eye = np.stack([er_c, eg_c, eb_c, np.ones_like(et)], axis=-1)
    p_eye = os.path.join(TEX_DIR, "eye_glow.png")
    write_png_rgba(p_eye, rgba_eye)

    return {
        "chrome_rough": load_packed_image(p_rough, "Non-Color"),
        "core_glow": load_packed_image(p_core, "sRGB"),
        "eye_glow": load_packed_image(p_eye, "sRGB"),
    }


# ---------------------------------------------------------------------------
# Scene & mesh utilities
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.fps = 30
    return scene


def set_smooth(mesh, smooth=True):
    mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.update()


def assign_box_uv(mesh, scale=2.0):
    """Assigns clean triplanar box UV coordinates so texture roughness maps never stretch or block."""
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    verts = mesh.vertices
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (co.x * scale + 0.5, co.y * scale + 0.5)
            elif ax >= ay:
                uv_layer[li].uv = (co.y * scale + 0.5, co.z * scale + 0.5)
            else:
                uv_layer[li].uv = (co.x * scale + 0.5, co.z * scale + 0.5)


def link_obj(obj, collection=None):
    col = collection or bpy.context.scene.collection
    if obj.name not in col.objects:
        col.objects.link(obj)
    return obj


def create_collection(name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def assign_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


# ---------------------------------------------------------------------------
# Materials (faithful dark glossy gunmetal chrome + vibrant cyan emission)
# ---------------------------------------------------------------------------
def make_materials(textures):
    mats = {}

    # 1. Dark Glossy Chrome Armor (smooth gunmetal, zero blocky normal noise!)
    m = bpy.data.materials.new("Mat_DarkChrome")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.095, 0.112, 0.145, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.72
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.55
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    tex_r = nt.nodes.new("ShaderNodeTexImage")
    tex_r.image = textures["chrome_rough"]
    nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mats["chrome"] = m

    # 2. Secondary Slightly Lighter Brushed Gunmetal Trim (bezel, crest, knee caps, back plate)
    m = bpy.data.materials.new("Mat_GunmetalTrim")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.145, 0.168, 0.210, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.90
    bsdf.inputs["Roughness"].default_value = 0.21
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.45
        bsdf.inputs["Coat Roughness"].default_value = 0.10
    mats["trim"] = m

    # 3. Inner Joints / Undersuit / Boot Sole (dark satin graphite)
    m = bpy.data.materials.new("Mat_DarkJoint")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.036, 0.042, 0.056, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.44
    bsdf.inputs["Roughness"].default_value = 0.52
    mats["joint"] = m

    # 4. Panel Seam Groove (crisp dark recessed line)
    m = bpy.data.materials.new("Mat_SeamGroove")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.012, 0.016, 0.024, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.35
    bsdf.inputs["Roughness"].default_value = 0.65
    mats["seam"] = m

    # 5. Glossy Obsidian Visor Glass (deep sleek black dome!)
    m = bpy.data.materials.new("Mat_VisorGlass")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.008, 0.012, 0.020, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.12
    bsdf.inputs["Roughness"].default_value = 0.045
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.95
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.90
        bsdf.inputs["Coat Roughness"].default_value = 0.03
    mats["visor"] = m

    # 6. Glowing Cyan Eyes (bright OLED gradient!)
    m = bpy.data.materials.new("Mat_GlowEye")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_e = nt.nodes.new("ShaderNodeTexImage")
    tex_e.image = textures["eye_glow"]
    nt.links.new(tex_e.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_e.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Emission Strength"].default_value = 4.8
    mats["glow_eye"] = m

    # 7. Glowing Cyan Core (radial arc-reactor gradient!)
    m = bpy.data.materials.new("Mat_GlowCore")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.image = textures["core_glow"]
    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["Emission Strength"].default_value = 5.4
    mats["glow_core"] = m

    # 8. Glowing Cyan Seam Accents / Ear Rings / Knee & Ankle Rings
    m = bpy.data.materials.new("Mat_GlowAccent")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.28, 0.90, 1.0, 1.0)
    bsdf.inputs["Emission Color"].default_value = (0.28, 0.90, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 4.2
    bsdf.inputs["Roughness"].default_value = 0.14
    mats["glow_accent"] = m

    # 9. Snowball prop
    m = bpy.data.materials.new("Mat_Snowball")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.93, 0.97, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.72
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.28
    mats["snow"] = m

    # 10. Santa Hat cozy plush crimson velvet
    m = bpy.data.materials.new("Mat_SantaRed")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.78, 0.045, 0.065, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.84
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.65
    mats["santa_red"] = m

    # 11. Santa Hat fluffy snow-white fur trim & pom-pom (also glove cuffs!)
    m = bpy.data.materials.new("Mat_SantaFur")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.96, 0.97, 0.99, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    bsdf.inputs["Metallic"].default_value = 0.0
    mats["santa_fur"] = m

    # 12. Glossy Boxing Glove leather red
    m = bpy.data.materials.new("Mat_BoxingGloveRed")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.86, 0.065, 0.11, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.06
    bsdf.inputs["Roughness"].default_value = 0.28
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.55
        bsdf.inputs["Coat Roughness"].default_value = 0.12
    mats["glove_red"] = m

    # 13. Holographic Mini-Keyboard dark glass slab
    m = bpy.data.materials.new("Mat_HoloKB")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.04, 0.09, 0.16, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.35
    bsdf.inputs["Roughness"].default_value = 0.16
    bsdf.inputs["Emission Color"].default_value = (0.08, 0.34, 0.48, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.75
    mats["holo_kb"] = m

    return mats


# ---------------------------------------------------------------------------
# Smooth analytical helmet math
# ---------------------------------------------------------------------------
def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0))) if edge1 != edge0 else 0.0
    return t * t * (3.0 - 2.0 * t)


HELMET_CENTER = Vector((0.0, 0.016, 0.736))


def helmet_surface_point(nx, ny, nz, inflate=0.0):
    """Exact chibi helmet silhouette matching front, side, and back turnaround."""
    l = math.sqrt(nx * nx + ny * ny + nz * nz)
    if l < 1e-6:
        return HELMET_CENTER.copy()
    nx, ny, nz = nx / l, ny / l, nz / l

    p_x = 0.236
    p_y_front = 0.214
    p_y_back = 0.258
    p_z_top = 0.244
    p_z_bot = 0.228

    xy_boost = 1.0 + 0.065 * (nx * nx) * (ny * ny) * 4.0
    chin_taper = 1.0 - 0.13 * smoothstep(-0.18, -0.95, nz)
    crown_taper = 1.0 - 0.025 * smoothstep(0.68, 1.0, nz)

    blend_y = smoothstep(-0.35, 0.35, ny)
    ry = p_y_front * (1.0 - blend_y) + p_y_back * blend_y
    blend_z = smoothstep(-0.35, 0.35, nz)
    rz = p_z_bot * (1.0 - blend_z) + p_z_top * blend_z

    x = nx * p_x * xy_boost * chin_taper * crown_taper
    y = ny * ry * xy_boost
    z = nz * rz

    chin_jut = smoothstep(-0.25, -0.82, nz) * smoothstep(0.1, -0.95, ny) * (1.0 - smoothstep(0.28, 0.85, abs(nx)))
    y -= 0.016 * chin_jut
    z += 0.010 * smoothstep(-0.78, -1.0, nz)

    back_bulge = smoothstep(0.0, 0.9, ny) * (1.0 - smoothstep(0.0, 0.85, abs(nz - 0.08)))
    y += 0.014 * back_bulge

    p = HELMET_CENTER + Vector((x, y, z))
    if inflate != 0.0:
        n_dir = Vector((nx, ny, nz))
        p += n_dir * inflate
    return p


def visor_contour_xz(angle):
    """
    Smooth parametric closed curve in normalized front visor coordinates (u, v)
    matching the iconic rounded-trapezoid chibi visor with subtle forehead brow notch!
    angle in [0, 2*pi).
    """
    ca = math.cos(angle)
    sa = math.sin(angle)
    # Superellipse rounded rectangle base
    rx = 0.178
    rz_top = 0.128
    rz_bot = 0.118
    p = 3.2
    ux = math.copysign(abs(ca) ** (2.0 / p), ca)
    uz = math.copysign(abs(sa) ** (2.0 / p), sa)

    # Wider cheeks / slightly tapered chin matching turnaround
    width_mod = 0.94 + 0.09 * smoothstep(-0.85, 0.30, uz)
    x = ux * rx * width_mod

    # Gentle bottom curve & crisp heroic brow V-dip in the middle!
    if uz >= 0.0:
        brow_dip = 0.022 * math.exp(-((ux / 0.34) ** 2)) * (uz ** 1.4)
        z = -0.024 + uz * rz_top - brow_dip
    else:
        z = -0.024 + uz * rz_bot

    return x, z


def project_front_to_helmet(x, z, inflate=0.0):
    """Projects front-view (x, z_rel_to_center) onto the front hemisphere (-Y) of the helmet."""
    # Scale comfortably inside unit sphere front face
    rx = x / 0.236
    rz = z / 0.232
    ny_sq = max(0.06, 1.0 - rx * rx - rz * rz)
    return helmet_surface_point(rx, -math.sqrt(ny_sq), rz, inflate=inflate)


def build_surface_band(name, unit_dirs, width, thickness, mat, col, closed=False):
    """Creates a razor-smooth beveled strap/seam band hugging the curved helmet dome."""
    bm = bmesh.new()
    pts = [helmet_surface_point(d[0], d[1], d[2], inflate=0.0) for d in unit_dirs]
    norms = [Vector(d).normalized() for d in unit_dirs]
    n_pts = len(pts)

    loops = []
    for i in range(n_pts):
        p = pts[i]
        n = norms[i]
        if closed:
            t = (pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]).normalized()
        elif i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        side = t.cross(n).normalized()
        # Rounded trapezoid cross-section (beveled band!)
        loop = [
            bm.verts.new(p - side * width - n * (thickness * 0.5)),
            bm.verts.new(p - side * (width * 0.72) + n * thickness),
            bm.verts.new(p + side * (width * 0.72) + n * thickness),
            bm.verts.new(p + side * width - n * (thickness * 0.5)),
        ]
        loops.append(loop)

    seg_count = n_pts if closed else n_pts - 1
    for i in range(seg_count):
        r0 = loops[i]
        r1 = loops[(i + 1) % n_pts]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    if not closed:
        bm.faces.new(loops[0][::-1])
        bm.faces.new(loops[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.2)
    obj = bpy.data.objects.new(name, mesh)
    assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


# ---------------------------------------------------------------------------
# Helmet, Smooth Visor Glass, Sculpted Visor Frame, Seams & Ear Pods
# ---------------------------------------------------------------------------
def build_helmet_and_visor(mats, col):
    parts = {}

    # 1. Pure liquid-smooth dark chrome helmet shell! (zero stair-stepping!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=24, use_grid_fill=True)
    for v in bm.verts:
        d = v.co.normalized()
        v.co = helmet_surface_point(d.x, d.y, d.z, inflate=0.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("Robot_Helmet_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=1.8)
    helmet = bpy.data.objects.new("Robot_Helmet", mesh)
    assign_mat(helmet, mats["chrome"])
    link_obj(helmet, col)
    parts["helmet"] = helmet

    # 2. Razor-smooth parametric Obsidian Visor Glass (radial polar grid hugging helmet front!)
    n_ang = 56
    n_rad = 10
    bm_v = bmesh.new()
    rings = []
    center_p = project_front_to_helmet(0.0, -0.024, inflate=0.0125)
    center_v = bm_v.verts.new(center_p)

    for ir in range(1, n_rad + 1):
        frac = ir / n_rad
        # Slight pillow curvature outward in center for sleek glossy highlight
        puff = (1.0 - frac * frac) * 0.0045
        ring = []
        for ia in range(n_ang):
            a = 2.0 * math.pi * ia / n_ang
            cx, cz = visor_contour_xz(a)
            p = project_front_to_helmet(cx * frac, -0.024 + (cz + 0.024) * frac, inflate=0.008 + puff)
            ring.append(bm_v.verts.new(p))
        rings.append(ring)

    for ia in range(n_ang):
        ni = (ia + 1) % n_ang
        bm_v.faces.new((center_v, rings[0][ni], rings[0][ia]))
    for ir in range(n_rad - 1):
        r0, r1 = rings[ir], rings[ir + 1]
        for ia in range(n_ang):
            ni = (ia + 1) % n_ang
            bm_v.faces.new((r0[ia], r0[ni], r1[ni], r1[ia]))

    bmesh.ops.recalc_face_normals(bm_v, faces=bm_v.faces[:])
    # Ensure visor faces point strictly toward -Y (camera front!)
    avg_n = sum((f.normal for f in bm_v.faces), Vector((0, 0, 0)))
    if avg_n.y > 0:
        bmesh.ops.reverse_faces(bm_v, faces=bm_v.faces[:])

    mesh_v = bpy.data.meshes.new("Robot_Visor_Mesh")
    bm_v.to_mesh(mesh_v)
    bm_v.free()
    set_smooth(mesh_v, True)
    visor = bpy.data.objects.new("Robot_Visor", mesh_v)
    assign_mat(visor, mats["visor"])
    link_obj(visor, col)
    parts["visor"] = visor

    # 3. Sculpted beveled Visor Rim Frame (continuous smooth tube tracing the exact visor contour!)
    bm_f = bmesh.new()
    frame_segs = 64
    tube_segs = 10
    tube_loops = []
    # Cross-section profile (outward_radial, outward_normal) — thick sleek beveled chrome rim!
    cross = [
        (-0.004, -0.008),
        (-0.003,  0.011),
        ( 0.006,  0.018),
        ( 0.018,  0.019),
        ( 0.025,  0.011),
        ( 0.026, -0.006),
    ]
    contour_pts = []
    contour_norms = []
    for ia in range(frame_segs):
        a = 2.0 * math.pi * ia / frame_segs
        cx, cz = visor_contour_xz(a)
        p = project_front_to_helmet(cx, cz, inflate=0.004)
        n = (p - HELMET_CENTER).normalized()
        contour_pts.append(p)
        contour_norms.append(n)

    for ia in range(frame_segs):
        p = contour_pts[ia]
        n = contour_norms[ia]
        t = (contour_pts[(ia + 1) % frame_segs] - contour_pts[(ia - 1) % frame_segs]).normalized()
        out_r = n.cross(t).normalized()
        # Ensure out_r points away from visor center
        center_vec = p - project_front_to_helmet(0.0, -0.024, inflate=0.004)
        if out_r.dot(center_vec) < 0:
            out_r = -out_r
        loop = [bm_f.verts.new(p + out_r * dr + n * dn) for dr, dn in cross]
        tube_loops.append(loop)

    for ia in range(frame_segs):
        l0 = tube_loops[ia]
        l1 = tube_loops[(ia + 1) % frame_segs]
        for k in range(len(cross)):
            nk = (k + 1) % len(cross)
            bm_f.faces.new((l0[k], l0[nk], l1[nk], l1[k]))

    bmesh.ops.recalc_face_normals(bm_f, faces=bm_f.faces[:])
    mesh_f = bpy.data.meshes.new("Robot_VisorFrame_Mesh")
    bm_f.to_mesh(mesh_f)
    bm_f.free()
    set_smooth(mesh_f, True)
    assign_box_uv(mesh_f, scale=2.0)
    visor_frame = bpy.data.objects.new("Robot_VisorFrame", mesh_f)
    assign_mat(visor_frame, mats["trim"])
    link_obj(visor_frame, col)
    parts["visor_frame"] = visor_frame

    # 4. Crisp sculpted dark-chrome seam bands (zero stair-stepping!)
    seams = []
    # Top center crest flank seams (left & right running front brow -> rear crown!)
    for side, s in (("L", 1.0), ("R", -1.0)):
        pts_crest = []
        for k in range(28):
            ang = -0.30 * math.pi + (1.10 * math.pi) * (k / 27.0)  # front brow over crown to back!
            ny = -math.cos(ang) * 0.96
            nz = math.sin(ang) * 0.96
            if nz < 0.05 and ny < 0:
                continue
            nx = s * 0.21
            v = Vector((nx, ny, nz)).normalized()
            pts_crest.append((v.x, v.y, v.z))
        seams.append(build_surface_band(f"Robot_HelmetSeamCrest_{side}", pts_crest, 0.0042, 0.0038, mats["seam"], col))

        # Diagonal side forehead seam sweeping from crest toward top of ear pod
        pts_brow = []
        for k in range(14):
            t = k / 13.0
            nx = s * (0.21 + 0.54 * t)
            ny = -0.58 + 0.72 * t
            nz = 0.66 - 0.34 * t
            v = Vector((nx, ny, nz)).normalized()
            pts_brow.append((v.x, v.y, v.z))
        seams.append(build_surface_band(f"Robot_HelmetSeamBrow_{side}", pts_brow, 0.0036, 0.0032, mats["seam"], col))

        # Rear vertical flank seams (matching back turnaround!)
        pts_rflank = []
        for k in range(12):
            t = k / 11.0
            nx = s * (0.42 + 0.10 * t)
            nz = 0.02 + 0.62 * t
            ny = math.sqrt(max(0.15, 1.0 - nx * nx - nz * nz))
            pts_rflank.append((nx, ny, nz))
        seams.append(build_surface_band(f"Robot_HelmetSeamBackFlank_{side}", pts_rflank, 0.0038, 0.0034, mats["seam"], col))

    # Rear horizontal helmet split seam running ear-to-ear across back skull!
    pts_back_h = []
    for k in range(25):
        a = -0.32 * math.pi + (0.64 * math.pi) * (k / 24.0)
        nx = math.sin(a) * 0.94
        ny = math.cos(a) * 0.94
        nz = -0.02 + 0.03 * math.cos(a)
        v = Vector((nx, ny, nz)).normalized()
        pts_back_h.append((v.x, v.y, v.z))
    seams.append(build_surface_band("Robot_HelmetSeamBackHoriz", pts_back_h, 0.0036, 0.0018, mats["seam"], col))

    # Slight raised top crest panel plate (center crown silhouette boost!)
    pts_center = []
    for k in range(26):
        ang = -0.18 * math.pi + (0.98 * math.pi) * (k / 25.0)
        ny = -math.cos(ang) * 0.96
        nz = math.sin(ang) * 0.96
        if nz < 0.05 and ny < 0:
            continue
        v = Vector((0.0, ny, nz)).normalized()
        pts_center.append((v.x, v.y, v.z))
    seams.append(build_surface_band("Robot_HelmetCrestPlate", pts_center, 0.040, 0.0052, mats["trim"], col))

    parts["seams"] = seams
    parts["ears"] = build_ear_pods(mats, col)
    return parts


def build_ear_pods(mats, col):
    ear_objs = []
    for side, sign in (("L", 1.0), ("R", -1.0)):
        bm = bmesh.new()
        segs = 40
        profile = [
            (-0.028, 0.098, 0),
            (-0.008, 0.100, 0),
            ( 0.006, 0.096, 0),
            ( 0.015, 0.089, 0),
            ( 0.021, 0.082, 1),
            ( 0.018, 0.072, 1),
            ( 0.022, 0.068, 2),  # GLOWING CYAN RING
            ( 0.026, 0.061, 2),
            ( 0.022, 0.054, 2),
            ( 0.017, 0.051, 1),
            ( 0.021, 0.046, 0),
            ( 0.026, 0.035, 0),
            ( 0.027, 0.004, 0),
        ]
        rings = []
        for ax, rad, _ in profile:
            ring = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                x = sign * (0.214 + ax)
                y = 0.016 + rad * math.cos(a)
                z = 0.728 + rad * math.sin(a)
                ring.append(bm.verts.new((x, y, z)))
            rings.append(ring)

        for p_i in range(len(rings) - 1):
            r0, r1 = rings[p_i], rings[p_i + 1]
            mat_i = profile[p_i + 1][2]
            for i in range(segs):
                ni = (i + 1) % segs
                verts = (r0[i], r0[ni], r1[ni], r1[i]) if sign > 0 else (r0[ni], r0[i], r1[i], r1[ni])
                f = bm.faces.new(verts)
                f.material_index = mat_i

        last = rings[-1]
        cv = bm.verts.new((sign * (0.214 + 0.028), 0.016, 0.728))
        for i in range(segs):
            ni = (i + 1) % segs
            verts = (last[i], last[ni], cv) if sign > 0 else (last[ni], last[i], cv)
            f = bm.faces.new(verts)
            f.material_index = 0

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        mesh = bpy.data.meshes.new(f"Robot_EarPod_{side}_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        set_smooth(mesh, True)
        assign_box_uv(mesh, scale=2.0)
        mesh.materials.append(mats["chrome"])
        mesh.materials.append(mats["seam"])
        mesh.materials.append(mats["glow_accent"])
        ear = bpy.data.objects.new(f"Robot_EarPod_{side}", mesh)
        link_obj(ear, col)
        ear_objs.append(ear)
    return ear_objs


# ---------------------------------------------------------------------------
# Glowing Cyan OLED Eyes with Shape Keys
# ---------------------------------------------------------------------------
def eye_arch_point(u, v, side_sign, eye_expr="basis"):
    width = 0.055
    height_top = 0.044
    height_bot = 0.026

    if v >= 0:
        arch = math.sqrt(max(0.0, 1.0 - (v * 0.96) ** 2))
        sx = u * width * (0.34 + 0.66 * arch)
        sz = v * height_top
    else:
        bot_arch = math.sqrt(max(0.0, 1.0 - (v * 0.78) ** 2))
        sx = u * width * (0.58 + 0.42 * bot_arch)
        sz = v * height_bot

    inner_dir = -side_sign
    is_inner = max(0.0, u * inner_dir)
    if eye_expr == "basis":
        sz -= 0.002 * (is_inner ** 2) * max(0.0, v)
    elif eye_expr == "blink":
        sz = sz * 0.12 - 0.009 - 0.005 * (u * u)
        sx *= 1.06
    elif eye_expr == "happy":
        bend = (1.0 - u * u) * 0.027
        sz = sz * 0.25 + bend - 0.010
        sx *= 1.08
    elif eye_expr == "angry":
        slant = is_inner * 0.028
        if v > 0:
            sz = sz * 0.78 - slant
        else:
            sz = sz * 0.72 + (1.0 - is_inner) * 0.004
        sx *= 1.05
    elif eye_expr == "wide":
        sx *= 1.12
        sz *= 1.24
    elif eye_expr == "smirk":
        sz = sz * 0.56 - 0.004 * (u * side_sign)
        sx *= 1.04

    x = side_sign * 0.086 + sx
    z_rel = -0.024 + sz
    # Float cleanly just proud of the visor glass (+0.0145 vs visor's +0.0125!) so zero z-fighting!
    return project_front_to_helmet(x, z_rel, inflate=0.0155)


def build_eyes_with_shapekeys(mats, col):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    nu, nv = 12, 10
    vert_meta = []

    for side_sign in (1.0, -1.0):
        grid = []
        for iv in range(nv + 1):
            row = []
            vp = -1.0 + 2.0 * iv / nv
            for iu in range(nu + 1):
                up = -1.0 + 2.0 * iu / nu
                pos = eye_arch_point(up, vp, side_sign, "basis")
                bv = bm.verts.new(pos)
                row.append(bv)
                vert_meta.append((bv, side_sign, up, vp))
            grid.append(row)

        for iv in range(nv):
            for iu in range(nu):
                f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
                for loop, (uu, vv) in zip(
                    f.loops,
                    ((iu / nu, iv / nv), ((iu + 1) / nu, iv / nv), ((iu + 1) / nu, (iv + 1) / nv), (iu / nu, (iv + 1) / nv)),
                ):
                    loop[uv_layer].uv = (uu, vv)

    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    meta_by_idx = {bv.index: (ss, uu, vv) for bv, ss, uu, vv in vert_meta}

    # Ensure eye normals strictly face -Y (camera front!)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    avg_n = sum((f.normal for f in bm.faces), Vector((0, 0, 0)))
    if avg_n.y > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])

    mesh = bpy.data.meshes.new("Robot_Eyes_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    mesh.materials.append(mats["glow_eye"])

    eyes = bpy.data.objects.new("Robot_Eyes", mesh)
    link_obj(eyes, col)

    eyes.shape_key_add(name="Basis", from_mix=False)

    def add_key(name, fn):
        sk = eyes.shape_key_add(name=name, from_mix=False)
        for i in range(len(mesh.vertices)):
            ss, uu, vv = meta_by_idx[i]
            sk.data[i].co = fn(ss, uu, vv)
        sk.value = 0.0

    add_key("Blink", lambda ss, u, v: eye_arch_point(u, v, ss, "blink"))
    add_key("Happy", lambda ss, u, v: eye_arch_point(u, v, ss, "happy"))
    add_key("Wink_L", lambda ss, u, v: eye_arch_point(u, v, ss, "blink" if ss > 0 else "basis"))
    add_key("Wink_R", lambda ss, u, v: eye_arch_point(u, v, ss, "blink" if ss < 0 else "basis"))
    add_key("Angry", lambda ss, u, v: eye_arch_point(u, v, ss, "angry"))
    add_key("Wide", lambda ss, u, v: eye_arch_point(u, v, ss, "wide"))
    add_key("Smirk", lambda ss, u, v: eye_arch_point(u, v, ss, "smirk" if ss > 0 else "happy"))
    return eyes


# ---------------------------------------------------------------------------
# Generic smooth body mesh helpers
# ---------------------------------------------------------------------------
def build_lofted_shell(name, rings_spec, segs=32, mat=None, col=None, cap_ends=True):
    bm = bmesh.new()
    rings = []
    for spec in rings_spec:
        cx, cy, cz = spec[0]
        rx, ry = spec[1], spec[2]
        psq = spec[3] if len(spec) > 3 else 2.2
        y_back_scale = spec[4] if len(spec) > 4 else 1.0
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ex = math.copysign(abs(ca) ** (2.0 / psq), ca)
            ey = math.copysign(abs(sa) ** (2.0 / psq), sa)
            sy = ry * (y_back_scale if ey > 0 else 1.0)
            ring.append(bm.verts.new((cx + rx * ex, cy + sy * ey, cz)))
        rings.append(ring)

    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_ends and len(rings) >= 2:
        c0 = bm.verts.new(Vector(rings_spec[0][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[0][ni], rings[0][i], c0))
        c1 = bm.verts.new(Vector(rings_spec[-1][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[-1][i], rings[-1][ni], c1))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.2)
    obj = bpy.data.objects.new(name, mesh)
    if mat:
        assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


def build_uv_sphere(name, center, radii, mat, col, segs=22, rings=14, rot_euler=None):
    """Creates a smooth ellipsoid rotated around ITS OWN center (never world origin!)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    rx, ry, rz = radii
    c = Vector(center)
    rot_m = Euler(rot_euler, "XYZ").to_matrix() if rot_euler else None
    for v in bm.verts:
        local = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        if rot_m:
            local = rot_m @ local
        v.co = c + local
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.4)
    obj = bpy.data.objects.new(name, mesh)
    assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


def build_glow_strip(name, points_world, width, thickness, normal_dir, mat, col):
    bm = bmesh.new()
    n = Vector(normal_dir).normalized()
    pts = [Vector(p) for p in points_world]
    top_l, top_r, bot_l, bot_r = [], [], [], []
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        side = tangent.cross(n).normalized()
        w = width * (0.62 if (i == 0 or i == len(pts) - 1) else 1.0)
        top_l.append(bm.verts.new(p + side * w + n * thickness))
        top_r.append(bm.verts.new(p - side * w + n * thickness))
        bot_l.append(bm.verts.new(p + side * w - n * (thickness * 0.6)))
        bot_r.append(bm.verts.new(p - side * w - n * (thickness * 0.6)))
    for i in range(len(pts) - 1):
        bm.faces.new((top_l[i], top_r[i], top_r[i + 1], top_l[i + 1]))
        bm.faces.new((bot_r[i], bot_l[i], bot_l[i + 1], bot_r[i + 1]))
        bm.faces.new((bot_l[i], top_l[i], top_l[i + 1], bot_l[i + 1]))
        bm.faces.new((top_r[i], bot_r[i], bot_r[i + 1], top_r[i + 1]))
    bm.faces.new((bot_l[0], bot_r[0], top_r[0], top_l[0]))
    bm.faces.new((top_l[-1], top_r[-1], bot_r[-1], bot_l[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    obj = bpy.data.objects.new(name, mesh)
    assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


def build_glow_ring(name, center, axis_normal, r_outer, r_inner, depth, mat, col, segs=32):
    bm = bmesh.new()
    n = Vector(axis_normal).normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()
    c = Vector(center)
    loops = []
    for rad, h in ((r_outer, -depth), (r_outer, depth), (r_inner, depth), (r_inner, -depth)):
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ring.append(bm.verts.new(c + (u * math.cos(a) + v * math.sin(a)) * rad + n * h))
        loops.append(ring)
    for li in range(4):
        r0, r1 = loops[li], loops[(li + 1) % 4]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.5)
    obj = bpy.data.objects.new(name, mesh)
    assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


def build_glow_disc(name, center, axis_normal, radius, thickness, mat, col, segs=32, has_uv=False):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap") if has_uv else None
    n = Vector(axis_normal).normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()
    c = Vector(center)
    front, back = [], []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        dir_r = u * ca + v * sa
        front.append((bm.verts.new(c + dir_r * radius + n * thickness), ca, sa))
        back.append(bm.verts.new(c + dir_r * radius - n * thickness))
    fc = bm.verts.new(c + n * (thickness * 1.4))
    bc = bm.verts.new(c - n * thickness)
    for i in range(segs):
        ni = (i + 1) % segs
        fv0, ca0, sa0 = front[i]
        fv1, ca1, sa1 = front[ni]
        f = bm.faces.new((fv0, fv1, fc))
        if has_uv:
            for loop, (uu, vv) in zip(
                f.loops,
                ((0.5 + 0.48 * ca0, 0.5 + 0.48 * sa0), (0.5 + 0.48 * ca1, 0.5 + 0.48 * sa1), (0.5, 0.5)),
            ):
                loop[uv_layer].uv = (uu, vv)
        bm.faces.new((back[ni], back[i], bc))
        bm.faces.new((back[i], back[ni], fv1, fv0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    obj = bpy.data.objects.new(name, mesh)
    assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


# ---------------------------------------------------------------------------
# Torso, Arms, Legs, Boots & Snowball
# ---------------------------------------------------------------------------
def build_neck_and_torso(mats, col):
    parts = {}

    parts["neck"] = build_lofted_shell(
        "Robot_Neck",
        [
            ((0, 0.005, 0.462), 0.068, 0.062, 2.0),
            ((0, 0.005, 0.476), 0.064, 0.058, 2.0),
            ((0, 0.005, 0.482), 0.056, 0.052, 2.0),
            ((0, 0.005, 0.489), 0.065, 0.058, 2.0),
            ((0, 0.005, 0.510), 0.064, 0.058, 2.0),
            ((0, 0.005, 0.522), 0.058, 0.052, 2.0),
        ],
        segs=28, mat=mats["joint"], col=col,
    )

    parts["torso_core"] = build_lofted_shell(
        "Robot_TorsoCore",
        [
            ((0, 0.006, 0.285), 0.082, 0.068, 2.4),
            ((0, 0.005, 0.318), 0.080, 0.068, 2.4),
            ((0, 0.003, 0.352), 0.094, 0.078, 2.4),
            ((0, 0.004, 0.402), 0.114, 0.092, 2.5),
            ((0, 0.006, 0.455), 0.108, 0.084, 2.3),
            ((0, 0.006, 0.476), 0.078, 0.066, 2.1),
        ],
        segs=32, mat=mats["joint"], col=col,
    )

    parts["chest_armor"] = build_lofted_shell(
        "Robot_ChestArmor",
        [
            ((0, 0.003, 0.348), 0.096, 0.084, 2.7, 0.96),
            ((0, 0.001, 0.376), 0.116, 0.097, 2.8, 0.96),
            ((0, 0.000, 0.408), 0.128, 0.105, 2.8, 0.95),
            ((0, 0.003, 0.440), 0.130, 0.098, 2.6, 0.94),
            ((0, 0.006, 0.465), 0.114, 0.086, 2.4, 0.92),
            ((0, 0.006, 0.478), 0.088, 0.070, 2.2, 0.92),
        ],
        segs=36, mat=mats["chrome"], col=col,
    )

    for idx, (zc, rx, ry, h) in enumerate([(0.333, 0.086, 0.077, 0.015), (0.304, 0.076, 0.071, 0.013)]):
        parts[f"ab_{idx}"] = build_lofted_shell(
            f"Robot_AbPlate_{idx}",
            [
                ((0, -0.005, zc - h), rx * 0.88, ry * 0.94, 2.9, 0.85),
                ((0, -0.007, zc), rx, ry, 3.0, 0.85),
                ((0, -0.005, zc + h), rx * 0.92, ry * 0.94, 2.9, 0.85),
            ],
            segs=28, mat=mats["chrome"], col=col,
        )

    parts["back_plate"] = build_lofted_shell(
        "Robot_BackShell",
        [
            ((0, 0.036, 0.340), 0.074, 0.056, 2.8),
            ((0, 0.044, 0.390), 0.104, 0.068, 3.0),
            ((0, 0.044, 0.440), 0.112, 0.064, 2.9),
            ((0, 0.032, 0.468), 0.086, 0.052, 2.5),
        ],
        segs=28, mat=mats["trim"], col=col,
    )

    # Flush glowing chest arc-reactor core!
    core_pos = Vector((0.0, -0.099, 0.409))
    core_norm = Vector((0.0, -0.992, 0.12)).normalized()
    parts["core_bezel"] = build_glow_ring(
        "Robot_CoreBezel", core_pos, core_norm, 0.044, 0.030, 0.0085, mats["trim"], col, segs=36
    )
    parts["core_glow"] = build_glow_disc(
        "Robot_CoreGlow", core_pos + core_norm * 0.005, core_norm, 0.032, 0.0045,
        mats["glow_core"], col, segs=36, has_uv=True,
    )

    glows_chest = []
    for side, s in (("L", 1.0), ("R", -1.0)):
        glows_chest.append(build_glow_strip(
            f"Robot_GlowChestSlit_{side}",
            [(s * 0.072, -0.095, 0.373), (s * 0.096, -0.081, 0.388)],
            0.0042, 0.0030, (s * 0.45, -0.89, 0.08), mats["glow_accent"], col,
        ))
        glows_chest.append(build_glow_strip(
            f"Robot_GlowWaistSlit_{side}",
            [(s * 0.068, -0.068, 0.320), (s * 0.079, -0.056, 0.340)],
            0.0038, 0.0028, (s * 0.55, -0.83, 0.05), mats["glow_accent"], col,
        ))
        glows_chest.append(build_glow_strip(
            f"Robot_GlowBackTrap_{side}",
            [(s * 0.052, 0.088, 0.456), (s * 0.080, 0.078, 0.458)],
            0.0038, 0.0028, (s * 0.25, 0.90, 0.36), mats["glow_accent"], col,
        ))
        glows_chest.append(build_glow_strip(
            f"Robot_GlowBackRib_{side}",
            [(s * 0.048, 0.104, 0.378), (s * 0.082, 0.092, 0.398)],
            0.0040, 0.0030, (s * 0.35, 0.93, 0.06), mats["glow_accent"], col,
        ))
    glows_chest.append(build_glow_strip(
        "Robot_GlowBackCenter",
        [(-0.018, 0.112, 0.415), (0.0, 0.114, 0.413), (0.018, 0.112, 0.415)],
        0.0042, 0.0030, (0.0, 1.0, 0.05), mats["glow_accent"], col,
    ))
    parts["chest_glows"] = glows_chest

    parts["pelvis"] = build_lofted_shell(
        "Robot_Pelvis",
        [
            ((0, 0.004, 0.232), 0.036, 0.058, 2.2),
            ((0, 0.004, 0.256), 0.078, 0.074, 2.5),
            ((0, 0.004, 0.286), 0.102, 0.082, 2.7),
            ((0, 0.004, 0.304), 0.094, 0.076, 2.6),
        ],
        segs=32, mat=mats["chrome"], col=col,
    )
    return parts


def orient_limb_loft(name, p_start, p_end, radii_list, segs=26, mat=None, col=None, cap=True):
    p0, p1 = Vector(p_start), Vector(p_end)
    vec = p1 - p0
    length = vec.length
    z_axis = vec.normalized()
    ref = Vector((0, 1, 0)) if abs(z_axis.y) < 0.9 else Vector((1, 0, 0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    bm = bmesh.new()
    rings = []
    for t, rx, ry, psq in radii_list:
        c = p0 + z_axis * (length * t)
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ex = math.copysign(abs(ca) ** (2.0 / psq), ca)
            ey = math.copysign(abs(sa) ** (2.0 / psq), sa)
            ring.append(bm.verts.new(c + x_axis * (rx * ex) + y_axis * (ry * ey)))
        rings.append(ring)

    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if cap:
        c0 = bm.verts.new(p0 + z_axis * (length * radii_list[0][0]))
        c1 = bm.verts.new(p0 + z_axis * (length * radii_list[-1][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[0][ni], rings[0][i], c0))
            bm.faces.new((rings[-1][i], rings[-1][ni], c1))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.5)
    obj = bpy.data.objects.new(name, mesh)
    if mat:
        assign_mat(obj, mat)
    link_obj(obj, col)
    return obj


def build_boot(name, cx, cy, mats, col):
    """Chunky cute chibi boot with flat dark sole strictly at Z = 0.0."""
    bm = bmesh.new()
    layers = [
        (0.000, -0.024, 0.046, 0.042, 0.076, 1),
        (0.013, -0.024, 0.049, 0.046, 0.081, 1),
        (0.019, -0.021, 0.050, 0.047, 0.080, 0),
        (0.038, -0.016, 0.048, 0.046, 0.074, 0),
        (0.054, -0.005, 0.043, 0.043, 0.055, 0),
        (0.068,  0.005, 0.039, 0.040, 0.042, 0),
    ]
    segs = 32
    rings = []
    for z, yoff, rx, ry_b, ry_f, _ in layers:
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ex = math.copysign(abs(ca) ** 0.78, ca)
            ey = math.copysign(abs(sa) ** 0.78, sa)
            ry = ry_b if ey > 0 else ry_f
            ring.append(bm.verts.new((cx + rx * ex, cy + yoff + ry * ey, z)))
        rings.append(ring)

    for li in range(len(rings) - 1):
        r0, r1 = rings[li], rings[li + 1]
        mat_i = layers[li + 1][5]
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.material_index = mat_i

    cb = bm.verts.new((cx, cy - 0.024, 0.0))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((rings[0][ni], rings[0][i], cb))
        f.material_index = 1

    ct = bm.verts.new((cx, cy + 0.005, 0.070))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((rings[-1][i], rings[-1][ni], ct))
        f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    assign_box_uv(mesh, scale=2.6)
    mesh.materials.append(mats["chrome"])
    mesh.materials.append(mats["joint"])
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    return obj


def build_arms_and_legs(mats, col):
    L = {}
    for side, s in (("L", 1.0), ("R", -1.0)):
        sh = Vector((s * 0.138, 0.005, 0.432))
        el = Vector((s * 0.198, 0.006, 0.352))
        wr = Vector((s * 0.248, -0.010, 0.270))
        hd = Vector((s * 0.262, -0.016, 0.244))

        hip = Vector((s * 0.072, 0.004, 0.266))
        kn = Vector((s * 0.082, -0.012, 0.150))
        ak = Vector((s * 0.088, 0.006, 0.060))

        # --- ARM ---
        sh_joint = build_uv_sphere(f"Robot_ShoulderJoint_{side}", sh, (0.041, 0.040, 0.040), mats["joint"], col)
        pauldron = build_uv_sphere(
            f"Robot_Pauldron_{side}", sh + Vector((s * 0.018, 0.0, 0.010)),
            (0.052, 0.050, 0.048), mats["chrome"], col, segs=28, rings=18,
        )
        p_disc_pos = sh + Vector((s * 0.068, 0.0, 0.012))
        p_disc_norm = Vector((s * 0.96, 0.0, 0.28)).normalized()
        p_bezel = build_glow_ring(
            f"Robot_PauldronBezel_{side}", p_disc_pos, p_disc_norm, 0.022, 0.016, 0.0038, mats["seam"], col, segs=28
        )
        p_glow = build_glow_disc(
            f"Robot_PauldronGlow_{side}", p_disc_pos + p_disc_norm * 0.0018, p_disc_norm, 0.016, 0.0028,
            mats["glow_accent"], col, segs=28,
        )

        upper_arm = orient_limb_loft(
            f"Robot_UpperArm_{side}", sh, el,
            [(0.16, 0.036, 0.036, 2.2), (0.50, 0.040, 0.041, 2.4), (0.86, 0.034, 0.035, 2.2)],
            segs=26, mat=mats["chrome"], col=col,
        )
        el_joint = build_uv_sphere(f"Robot_ElbowJoint_{side}", el, (0.032, 0.032, 0.031), mats["joint"], col)

        forearm = orient_limb_loft(
            f"Robot_Forearm_{side}", el, wr,
            [(0.12, 0.034, 0.034, 2.3), (0.45, 0.043, 0.044, 2.7), (0.84, 0.038, 0.038, 2.6), (0.98, 0.029, 0.029, 2.3)],
            segs=28, mat=mats["chrome"], col=col,
        )
        arm_dir = (wr - el).normalized()
        fa_mid = el.lerp(wr, 0.48)
        out_dir = Vector((s * 0.90, -0.30, 0.25)).normalized()
        fa_glow = build_glow_strip(
            f"Robot_GlowForearm_{side}",
            [fa_mid - arm_dir * 0.026 + out_dir * 0.041, fa_mid + arm_dir * 0.026 + out_dir * 0.041],
            0.0040, 0.0028, out_dir, mats["glow_accent"], col,
        )
        wr_joint = build_uv_sphere(f"Robot_WristJoint_{side}", wr, (0.024, 0.024, 0.023), mats["joint"], col)

        # Cute chibi palm (rotated around ITS OWN center `hd` — firmly attached to wrist!)
        palm = build_uv_sphere(
            f"Robot_Palm_{side}", hd, (0.028, 0.025, 0.032), mats["chrome"], col,
            segs=22, rings=14, rot_euler=(0.14, -s * 0.36, 0.0),
        )
        # Thumb solidly anchored in palm
        th_p0 = hd + Vector((-s * 0.015, -0.013, 0.002))
        th_p1 = th_p0 + Vector((-s * 0.014, -0.016, -0.024))
        thumb = orient_limb_loft(
            f"Robot_Thumb_{side}", th_p0, th_p1,
            [(0.0, 0.012, 0.012, 2.0), (0.6, 0.0105, 0.0105, 2.0), (1.0, 0.0075, 0.0075, 2.0)],
            segs=14, mat=mats["joint"], col=col,
        )
        fingers = []
        for fi, (y_off, flen) in enumerate([(-0.016, 0.032), (-0.001, 0.036), (0.014, 0.030)]):
            f_p0 = hd + Vector((s * 0.008, y_off, -0.018))
            f_p1 = f_p0 + Vector((-s * 0.011, y_off * 0.10, -flen))
            fg = orient_limb_loft(
                f"Robot_Finger_{side}_{fi}", f_p0, f_p1,
                [(0.0, 0.011, 0.011, 2.1), (0.55, 0.010, 0.010, 2.1), (1.0, 0.0075, 0.0075, 2.0)],
                segs=14, mat=mats["joint"], col=col,
            )
            fingers.append(fg)

        # --- LEG ---
        hip_joint = build_uv_sphere(f"Robot_HipJoint_{side}", hip, (0.044, 0.044, 0.044), mats["joint"], col)
        thigh = orient_limb_loft(
            f"Robot_Thigh_{side}", hip, kn,
            [(0.06, 0.047, 0.050, 2.5), (0.46, 0.052, 0.054, 2.6), (0.86, 0.044, 0.047, 2.6)],
            segs=28, mat=mats["chrome"], col=col,
        )
        th_glow_c = hip.lerp(kn, 0.80) + Vector((0.0, -0.049, 0.0))
        th_glow = build_glow_strip(
            f"Robot_GlowThigh_{side}",
            [th_glow_c + Vector((-0.016, 0.0, 0.0)), th_glow_c + Vector((0.016, 0.0, 0.0))],
            0.0040, 0.0030, (0.0, -1.0, 0.1), mats["glow_accent"], col,
        )

        kn_joint = build_uv_sphere(f"Robot_KneeJoint_{side}", kn, (0.036, 0.037, 0.035), mats["joint"], col)
        kn_cap = build_uv_sphere(
            f"Robot_KneeCap_{side}", kn + Vector((0.0, -0.022, 0.003)),
            (0.036, 0.026, 0.034), mats["trim"], col, segs=22, rings=14,
        )
        kn_ring = build_glow_ring(
            f"Robot_GlowKneeRing_{side}", kn + Vector((s * 0.047, 0.0, 0.0)),
            (s, 0.0, 0.0), 0.0145, 0.009, 0.0032, mats["glow_accent"], col, segs=26,
        )

        shin = orient_limb_loft(
            f"Robot_Shin_{side}", kn, ak,
            [(0.12, 0.044, 0.046, 2.5), (0.48, 0.049, 0.052, 2.7), (0.86, 0.045, 0.048, 2.6)],
            segs=28, mat=mats["chrome"], col=col,
        )
        calf_glow_c = kn.lerp(ak, 0.52) + Vector((0.0, 0.052, 0.0))
        calf_glow = build_glow_strip(
            f"Robot_GlowCalf_{side}",
            [calf_glow_c + Vector((-0.016, 0.0, 0.0)), calf_glow_c + Vector((0.016, 0.0, 0.0))],
            0.0038, 0.0028, (0.0, 1.0, 0.0), mats["glow_accent"], col,
        )

        ak_joint = build_uv_sphere(f"Robot_AnkleJoint_{side}", ak, (0.033, 0.035, 0.030), mats["joint"], col)
        ak_ring = build_glow_ring(
            f"Robot_GlowAnkleRing_{side}", ak + Vector((s * 0.046, 0.0, -0.002)),
            (s, 0.0, 0.0), 0.015, 0.0095, 0.0032, mats["glow_accent"], col, segs=26,
        )

        boot = build_boot(f"Robot_Boot_{side}", ak.x, ak.y, mats, col)

        L[side] = {
            "sh": sh, "el": el, "wr": wr, "hd": hd,
            "hip": hip, "kn": kn, "ak": ak,
            "bones_map": {
                "UpperArm": [sh_joint, pauldron, p_bezel, p_glow, upper_arm],
                "Forearm": [el_joint, forearm, fa_glow],
                "Hand": [wr_joint, palm],
                "Thumb": [thumb],
                "Fingers": fingers,
                "Thigh": [hip_joint, thigh, th_glow],
                "Shin": [kn_joint, kn_cap, kn_ring, shin, calf_glow],
                "Foot": [ak_joint, ak_ring, boot],
            },
        }
    return L


def build_snowball_prop(mats, col):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.072)
    rng = np.random.default_rng(101)
    for v in bm.verts:
        v.co *= 1.0 + float(rng.uniform(-0.055, 0.055))
    mesh = bpy.data.meshes.new("Robot_Snowball_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    obj = bpy.data.objects.new("Robot_Snowball", mesh)
    assign_mat(obj, mats["snow"])
    obj.location = Vector((-0.26, -0.05, 0.24))
    obj.scale = Vector((0.001, 0.001, 0.001))
    link_obj(obj, col)
    return obj


def build_santa_hat(mats, col):
    """
    Sculpts a plush cozy Santa hat perched cleanly atop the chibi helmet
    (tilted playfully slightly back/right so it never blocks the visor or eyes!).
    Returns a single combined multi-material mesh object: Robot_SantaHat.
    """
    bm = bmesh.new()
    # Hat sits angled slightly back (+Y) and gently tilted to robot's left (+X)
    tilt = Euler((math.radians(-16), math.radians(-10), 0.0), "XYZ").to_matrix()
    base_center = Vector((0.0, 0.032, 0.892))

    # 1. Curved drooping red velvet cone along spline
    spine = [
        (0.000, 0.000, 0.000, 0.194),
        (0.008, 0.014, 0.056, 0.168),
        (0.022, 0.036, 0.116, 0.132),
        (0.048, 0.068, 0.166, 0.094),
        (0.094, 0.104, 0.196, 0.062),
        (0.152, 0.128, 0.186, 0.038),
        (0.198, 0.136, 0.142, 0.022),
        (0.222, 0.134, 0.094, 0.012),
    ]
    segs = 28
    rings = []
    for idx, (sx, sy, sz, rad) in enumerate(spine):
        p = Vector((sx, sy, sz))
        if idx == 0:
            t_vec = (Vector(spine[1][:3]) - p).normalized()
        elif idx == len(spine) - 1:
            t_vec = (p - Vector(spine[-2][:3])).normalized()
        else:
            t_vec = (Vector(spine[idx + 1][:3]) - Vector(spine[idx - 1][:3])).normalized()
        ref = Vector((0, 1, 0)) if abs(t_vec.y) < 0.9 else Vector((1, 0, 0))
        u_vec = t_vec.cross(ref).normalized()
        v_vec = t_vec.cross(u_vec).normalized()
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            # Slightly oval brim hugging wide chibi helmet
            rx = rad * (1.06 if idx < 2 else 1.0)
            ry = rad * (1.02 if idx < 2 else 1.0)
            local = p + u_vec * (math.cos(a) * rx) + v_vec * (math.sin(a) * ry)
            ring.append(bm.verts.new(base_center + tilt @ local))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.material_index = 0  # santa_red

    # Close tip
    tip_v = bm.verts.new(base_center + tilt @ Vector((0.232, 0.132, 0.072)))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((rings[-1][i], rings[-1][ni], tip_v))
        f.material_index = 0

    # 2. Fluffy white fur brim (ring of slightly varied overlapping plush puffs!)
    n_puffs = 22
    for i in range(n_puffs):
        a = 2.0 * math.pi * i / n_puffs
        puff_r = 0.044 + 0.005 * math.sin(i * 3.1)
        px = math.cos(a) * 0.200
        py = math.sin(a) * 0.194
        pz = 0.004 + 0.005 * math.cos(i * 2.7)
        c_world = base_center + tilt @ Vector((px, py, pz))
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=puff_r)
        for v in ret["verts"]:
            v.co = c_world + (v.co - Vector((0, 0, 0))) * Vector((1.05, 1.05, 0.88))
        # Assign fur material (index 1) to newly created faces
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 1

    # 3. Fluffy white pom-pom at the drooping tip!
    pom_world = base_center + tilt @ Vector((0.234, 0.132, 0.068))
    ret_pom = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.052)
    rng = np.random.default_rng(77)
    for v in ret_pom["verts"]:
        v.co = pom_world + v.co * (1.0 + float(rng.uniform(-0.08, 0.08)))
    for v in ret_pom["verts"]:
        for f in v.link_faces:
            f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("Robot_SantaHat_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, True)
    mesh.materials.append(mats["santa_red"])
    mesh.materials.append(mats["santa_fur"])
    hat = bpy.data.objects.new("Robot_SantaHat", mesh)
    link_obj(hat, col)
    return hat


def build_boxing_gloves(limbs, mats, col):
    """Cute oversized puffy crimson boxing gloves with white cuffs + cyan ring accent!"""
    gloves = {}
    for side, s in (("L", 1.0), ("R", -1.0)):
        hd = limbs[side]["hd"]
        wr = limbs[side]["wr"]
        bm = bmesh.new()

        # Wrist-to-knuckle axis
        axis = (hd - wr).normalized()
        c_main = hd + axis * 0.018
        # Main rounded puffy fist sphere
        ret_main = bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=14, radius=1.0)
        for v in ret_main["verts"]:
            v.co = c_main + Vector((v.co.x * 0.064, v.co.y * 0.068, v.co.z * 0.070))
            for f in v.link_faces:
                f.material_index = 0  # glove_red

        # Puffy side thumb lobe
        c_thumb = c_main + Vector((-s * 0.044, -0.022, 0.008))
        ret_th = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
        for v in ret_th["verts"]:
            v.co = c_thumb + Vector((v.co.x * 0.030, v.co.y * 0.032, v.co.z * 0.036))
            for f in v.link_faces:
                f.material_index = 0

        # White taped wrist cuff ring
        c_cuff = wr.lerp(hd, 0.15)
        ret_cuff = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=1.0)
        for v in ret_cuff["verts"]:
            v.co = c_cuff + Vector((v.co.x * 0.048, v.co.y * 0.048, v.co.z * 0.028))
            for f in v.link_faces:
                f.material_index = 1  # santa_fur (white cuff)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        mesh = bpy.data.meshes.new(f"Robot_BoxingGlove_{side}_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        set_smooth(mesh, True)
        mesh.materials.append(mats["glove_red"])
        mesh.materials.append(mats["santa_fur"])
        obj = bpy.data.objects.new(f"Robot_BoxingGlove_{side}", mesh)
        link_obj(obj, col)
        gloves[side] = obj
    return gloves


def build_mini_keyboard_prop(mats, col):
    """Sleek, clearly visible floating holographic mechanical mini-keyboard for typing animation."""
    bm = bmesh.new()

    # 1. Bigger sleek dark-navy holographic chassis (0.43 wide x 0.175 deep x 0.018 thick)
    mat_base = Matrix.Diagonal((0.43, 0.175, 0.018, 1.0))
    ret_b = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_base)
    for v in ret_b["verts"]:
        for f in v.link_faces:
            f.material_index = 0  # holo_kb

    # 2. Crisp glowing cyan perimeter trim rails (makes silhouette pop clearly on desktop!)
    frame_bars = [
        ((0.0,  0.090, 0.002), (0.442, 0.008, 0.014)),
        ((0.0, -0.090, 0.002), (0.442, 0.008, 0.014)),
        ((-0.218, 0.0, 0.002), (0.008, 0.186, 0.014)),
        (( 0.218, 0.0, 0.002), (0.008, 0.186, 0.014)),
    ]
    for pos, dims in frame_bars:
        m = Matrix.Translation(pos) @ Matrix.Diagonal((dims[0], dims[1], dims[2], 1.0))
        ret_f = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        for v in ret_f["verts"]:
            for f in v.link_faces:
                f.material_index = 1  # glow_accent

    # 3. 4 staggered rows of raised glowing cyan keycaps (including wide Space, Shift & Enter!)
    row_ys = [-0.056, -0.019, 0.018, 0.055]
    for r, ky in enumerate(row_ys):
        if r == 0:
            # Bottom modifier row with big spacebar
            specs = [
                (-0.172, 0.044), (-0.122, 0.036),
                ( 0.000, 0.156),  # wide spacebar!
                ( 0.122, 0.036), ( 0.172, 0.044),
            ]
        elif r == 1:
            # Shift row
            specs = [(-0.168, 0.052)] + [(-0.118 + c * 0.034, 0.027) for c in range(7)] + [(0.160, 0.064)]
        elif r == 2:
            # Home row with Enter key
            specs = [(-0.174, 0.040)] + [(-0.128 + c * 0.033, 0.027) for c in range(8)] + [(0.168, 0.050)]
        else:
            # Number/function row
            specs = [(-0.176 + c * 0.0352, 0.027) for c in range(11)]
        for kx, kw in specs:
            km = Matrix.Translation((kx, ky, 0.013)) @ Matrix.Diagonal((kw, 0.027, 0.009, 1.0))
            ret_k = bmesh.ops.create_cube(bm, size=1.0, matrix=km)
            for v in ret_k["verts"]:
                for f in v.link_faces:
                    f.material_index = 1  # glow_accent

    # Position comfortably in front of robot waist, tilted 26° toward viewer camera so keys glow visibly!
    tilt = Euler((math.radians(26), 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((0.0, -0.295, 0.312)) @ tilt, verts=bm.verts[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("Robot_MiniKeyboard_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh, False)
    mesh.materials.append(mats["holo_kb"])
    mesh.materials.append(mats["glow_accent"])
    kb = bpy.data.objects.new("Robot_MiniKeyboard", mesh)
    link_obj(kb, col)
    return kb


# ---------------------------------------------------------------------------
# Armature Rigging (Foot strictly horizontal matching IK_Foot -> flat soles!)
# ---------------------------------------------------------------------------
def build_armature(limbs, col):
    arm_data = bpy.data.armatures.new("ChibiRobot_Armature")
    arm_obj = bpy.data.objects.new("ChibiRobot_Rig", arm_data)
    link_obj(arm_obj, col)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def make_bone(name, head, tail, parent=None, connect=False, deform=True):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.use_deform = deform
        if parent:
            b.parent = parent
            b.use_connect = connect
        return b

    root = make_bone("Root", (0, 0, 0.0), (0, -0.18, 0.0), deform=False)
    pelvis = make_bone("Pelvis", (0, 0.004, 0.275), (0, 0.004, 0.338), parent=root)
    spine = make_bone("Spine", (0, 0.004, 0.338), (0, 0.004, 0.402), parent=pelvis, connect=True)
    chest = make_bone("Chest", (0, 0.004, 0.402), (0, 0.005, 0.465), parent=spine, connect=True)
    neck = make_bone("Neck", (0, 0.005, 0.465), (0, 0.008, 0.512), parent=chest, connect=True)
    make_bone("Head", (0, 0.008, 0.512), (0, 0.015, 0.890), parent=neck, connect=True)
    make_bone("SnowballBone", (-0.26, -0.05, 0.24), (-0.26, -0.14, 0.24), parent=root, deform=True)
    make_bone("KeyboardBone", (0.0, -0.295, 0.312), (0.0, -0.385, 0.312), parent=root, deform=True)

    for side, s in (("L", 1.0), ("R", -1.0)):
        j = limbs[side]
        clav = make_bone(f"Clavicle.{side}", (s * 0.04, 0.005, 0.436), j["sh"], parent=chest)
        uarm = make_bone(f"UpperArm.{side}", j["sh"], j["el"], parent=clav, connect=False)
        farm = make_bone(f"Forearm.{side}", j["el"], j["wr"], parent=uarm, connect=True)
        hand = make_bone(f"Hand.{side}", j["wr"], j["hd"], parent=farm, connect=True)
        make_bone(
            f"Thumb.{side}",
            j["hd"] + Vector((-s * 0.015, -0.013, 0.002)),
            j["hd"] + Vector((-s * 0.029, -0.029, -0.022)),
            parent=hand,
        )
        make_bone(
            f"Fingers.{side}",
            j["hd"] + Vector((s * 0.008, 0.0, -0.018)),
            j["hd"] + Vector((-s * 0.003, 0.0, -0.054)),
            parent=hand,
        )

        knee_hint = j["kn"] + Vector((0.0, -0.008, 0.0))
        thigh = make_bone(f"Thigh.{side}", j["hip"], knee_hint, parent=pelvis)
        shin = make_bone(f"Shin.{side}", knee_hint, j["ak"], parent=thigh, connect=True)
        # Strictly HORIZONTAL matching IK_Foot -> zero pitch tilt at rest, soles flat at Z=0.0!
        make_bone(f"Foot.{side}", j["ak"], j["ak"] + Vector((0.0, -0.095, 0.0)), parent=shin, connect=False)
        make_bone(f"IK_Foot.{side}", j["ak"], j["ak"] + Vector((0.0, -0.095, 0.0)), parent=root, deform=False)
        make_bone(
            f"Pole_Knee.{side}",
            knee_hint + Vector((0.0, -0.32, 0.0)),
            knee_hint + Vector((0.0, -0.38, 0.0)),
            parent=root, deform=False,
        )

    bpy.ops.object.mode_set(mode="OBJECT")

    for side in ("L", "R"):
        pb_shin = arm_obj.pose.bones[f"Shin.{side}"]
        ik = pb_shin.constraints.new("IK")
        ik.target = arm_obj
        ik.subtarget = f"IK_Foot.{side}"
        ik.pole_target = arm_obj
        ik.pole_subtarget = f"Pole_Knee.{side}"
        ik.pole_angle = -math.pi * 0.5
        ik.chain_count = 2
        ik.use_stretch = False

        pb_foot = arm_obj.pose.bones[f"Foot.{side}"]
        cr = pb_foot.constraints.new("COPY_ROTATION")
        cr.target = arm_obj
        cr.subtarget = f"IK_Foot.{side}"
        cr.mix_mode = "REPLACE"

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    return arm_obj


def bind_object_rigid(obj, rig, bone_name):
    vg = obj.vertex_groups.new(name=bone_name)
    all_verts = [v.index for v in obj.data.vertices]
    if all_verts:
        vg.add(all_verts, 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    obj.parent = rig
    obj.matrix_parent_inverse = rig.matrix_world.inverted()


def bind_all_parts(rig, helmet_parts, eyes, torso, limbs, snowball, santa_hat, gloves, keyboard):
    head_objs = [helmet_parts["helmet"], helmet_parts["visor"], helmet_parts["visor_frame"], eyes, santa_hat]
    head_objs.extend(helmet_parts["seams"])
    head_objs.extend(helmet_parts["ears"])
    for obj in head_objs:
        bind_object_rigid(obj, rig, "Head")

    bind_object_rigid(torso["neck"], rig, "Neck")
    bind_object_rigid(torso["torso_core"], rig, "Spine")
    bind_object_rigid(torso["chest_armor"], rig, "Chest")
    bind_object_rigid(torso["back_plate"], rig, "Chest")
    bind_object_rigid(torso["core_bezel"], rig, "Chest")
    bind_object_rigid(torso["core_glow"], rig, "Chest")
    bind_object_rigid(torso["ab_0"], rig, "Spine")
    bind_object_rigid(torso["ab_1"], rig, "Spine")
    for g in torso["chest_glows"]:
        bind_object_rigid(g, rig, "Spine" if "Waist" in g.name else "Chest")
    bind_object_rigid(torso["pelvis"], rig, "Pelvis")

    for side in ("L", "R"):
        bm = limbs[side]["bones_map"]
        for bone_key, objs in bm.items():
            for obj in objs:
                bind_object_rigid(obj, rig, f"{bone_key}.{side}")
        bind_object_rigid(gloves[side], rig, f"Hand.{side}")

    bind_object_rigid(snowball, rig, "SnowballBone")
    bind_object_rigid(keyboard, rig, "KeyboardBone")


# ---------------------------------------------------------------------------
# Animation helpers (readable wide silhouettes + silky AUTO_CLAMPED easing!)
# ---------------------------------------------------------------------------
def reset_pose(rig):
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    if "SnowballBone" in rig.pose.bones:
        rig.pose.bones["SnowballBone"].scale = (0.001, 0.001, 0.001)
    if "KeyboardBone" in rig.pose.bones:
        rig.pose.bones["KeyboardBone"].scale = (0.001, 0.001, 0.001)


def reset_eyes(eyes):
    if eyes.data.shape_keys:
        for kb in eyes.data.shape_keys.key_blocks:
            if kb.name != "Basis":
                kb.value = 0.0


def kf_bone(rig, name, frame, loc=None, rot_deg=None, scale=None):
    pb = rig.pose.bones[name]
    if loc is not None:
        pb.location = Vector(loc)
        pb.keyframe_insert("location", frame=frame)
    if rot_deg is not None:
        pb.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        pb.keyframe_insert("rotation_euler", frame=frame)
    if scale is not None:
        pb.scale = Vector(scale)
        pb.keyframe_insert("scale", frame=frame)


def kf_arm_world(rig, name, frame, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
    """
    Applies intuitive armature/world-space rotation to an arm/hand bone regardless of bone roll!
      rx_deg: pitch forward (-X raises forward toward -Y) / back (+X)
      ry_deg: roll sideways (for .L, -Y raises OUT/UP; for .R, +Y raises OUT/UP)
      rz_deg: yaw twist around vertical Z axis
    """
    bone = rig.data.bones[name]
    rest_3 = bone.matrix_local.to_3x3()
    world_r = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), "XYZ").to_matrix()
    local_r = rest_3.inverted() @ world_r @ rest_3
    pb = rig.pose.bones[name]
    pb.rotation_euler = local_r.to_euler("XYZ")
    pb.keyframe_insert("rotation_euler", frame=frame)


def kf_eye(eyes, key_name, frame, val):
    kb = eyes.data.shape_keys.key_blocks[key_name]
    kb.value = val
    kb.keyframe_insert("value", frame=frame)


def smooth_action_fcurves(action):
    fcurves = []
    if getattr(action, "is_action_layered", False):
        for layer in action.layers:
            for strip in layer.strips:
                for slot in action.slots:
                    cbag = strip.channelbag(slot)
                    if cbag:
                        fcurves.extend(cbag.fcurves)
    elif hasattr(action, "fcurves"):
        fcurves.extend(action.fcurves)
    for fc in fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"


def push_action_to_nla(obj, action, track_name):
    if not obj.animation_data:
        obj.animation_data_create()
    track = obj.animation_data.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(track_name, 1, action)
    strip.action_frame_start = action.frame_range[0]
    strip.action_frame_end = action.frame_range[1]
    track.mute = True
    obj.animation_data.action = None
    return track


def begin_clip(rig, eyes, clip_name):
    reset_pose(rig)
    reset_eyes(eyes)
    rig_act = bpy.data.actions.new(f"{clip_name}_Rig")
    eye_act = bpy.data.actions.new(f"{clip_name}_Eyes")
    if not rig.animation_data:
        rig.animation_data_create()
    if not eyes.data.shape_keys.animation_data:
        eyes.data.shape_keys.animation_data_create()
    rig.animation_data.action = rig_act
    eyes.data.shape_keys.animation_data.action = eye_act
    return rig_act, eye_act


def finish_clip(rig, eyes, rig_act, eye_act, clip_name):
    smooth_action_fcurves(rig_act)
    smooth_action_fcurves(eye_act)
    push_action_to_nla(rig, rig_act, clip_name)
    push_action_to_nla(eyes.data.shape_keys, eye_act, clip_name)


def build_all_animations(rig, eyes):
    # 1. IDLE (120 frames = 4.0s loop)
    ra, ea = begin_clip(rig, eyes, "idle")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 120, scale=(0.001, 0.001, 0.001))
    for f in (1, 30, 60, 90, 120):
        t = (f - 1) / 119.0
        breath = math.sin(t * 2.0 * math.pi * 2.0)
        sway = math.sin(t * 2.0 * math.pi)
        kf_bone(rig, "Pelvis", f, loc=(0.004 * sway, 0.0, -0.006 * breath), rot_deg=(0, 1.4 * sway, 0))
        kf_bone(rig, "Chest", f, rot_deg=(1.8 * breath, -1.2 * sway, 2.0 * sway))
        kf_bone(rig, "Head", f, rot_deg=(-2.2 * breath + 1.5, 4.0 * sway, -3.5 * sway))
        kf_bone(rig, "UpperArm.L", f, rot_deg=(2.0 * breath, 0, -4.0 - 2.5 * breath))
        kf_bone(rig, "UpperArm.R", f, rot_deg=(2.0 * breath, 0, 4.0 + 2.5 * breath))
        kf_bone(rig, "Forearm.L", f, rot_deg=(-8.0 - 3.0 * breath, 0, 0))
        kf_bone(rig, "Forearm.R", f, rot_deg=(-8.0 - 3.0 * breath, 0, 0))
        kf_bone(rig, "IK_Foot.L", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))
    for f, v in [(1, 0.0), (72, 0.0), (76, 1.0), (79, 1.0), (84, 0.0), (120, 0.0)]:
        kf_eye(eyes, "Blink", f, v)
    finish_clip(rig, eyes, ra, ea, "idle")

    # 2. WALK (32 frames = 1.07s cute confident walk loop)
    ra, ea = begin_clip(rig, eyes, "walk")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 33, scale=(0.001, 0.001, 0.001))
    for f in (1, 9, 17, 25, 33):
        phase = ((f - 1) / 32.0) * 2.0 * math.pi
        sp, cp = math.sin(phase), math.cos(phase)
        bob = abs(sp) * 0.022 - 0.010
        kf_bone(rig, "Pelvis", f, loc=(0.012 * cp, 0.0, bob), rot_deg=(4.0, 4.2 * cp, 6.0 * sp))
        kf_bone(rig, "Chest", f, rot_deg=(3.0, -3.5 * cp, -9.0 * sp))
        kf_bone(rig, "Head", f, rot_deg=(-4.0, -3.0 * sp, 5.0 * sp))

        stride = 0.088
        l_z = max(0.0, cp) * 0.052
        r_z = max(0.0, -cp) * 0.052
        kf_bone(rig, "IK_Foot.L", f, loc=(0.0, -stride * sp, l_z), rot_deg=(-12.0 * max(0.0, cp), 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0.0, stride * sp, r_z), rot_deg=(-12.0 * max(0.0, -cp), 0, 0))
        kf_bone(rig, "UpperArm.L", f, rot_deg=(28.0 * sp, 0, -6.0))
        kf_bone(rig, "UpperArm.R", f, rot_deg=(-28.0 * sp, 0, 6.0))
        kf_bone(rig, "Forearm.L", f, rot_deg=(-18.0 - 10.0 * max(0.0, -sp), 0, 0))
        kf_bone(rig, "Forearm.R", f, rot_deg=(-18.0 - 10.0 * max(0.0, sp), 0, 0))
    kf_eye(eyes, "Happy", 1, 0.25)
    kf_eye(eyes, "Happy", 17, 0.38)
    kf_eye(eyes, "Happy", 33, 0.25)
    finish_clip(rig, eyes, ra, ea, "walk")

    # 3. INTERACT (75 frames = 2.5s wide readable friendly wave + head tilt!)
    ra, ea = begin_clip(rig, eyes, "interact")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 75, scale=(0.001, 0.001, 0.001))
    for b in ("Pelvis", "Chest", "Head", "UpperArm.L", "UpperArm.R", "Forearm.L", "Forearm.R", "Hand.R", "IK_Foot.L", "IK_Foot.R"):
        kf_bone(rig, b, 1, loc=(0, 0, 0), rot_deg=(0, 0, 0))
    kf_bone(rig, "Pelvis", 10, loc=(0, 0, -0.022), rot_deg=(3, 0, 0))
    kf_bone(rig, "Pelvis", 20, loc=(0, 0, 0.028), rot_deg=(-3, 4, -5))
    kf_bone(rig, "Pelvis", 34, loc=(0, 0, 0.0), rot_deg=(0, 5, -3))
    kf_bone(rig, "Pelvis", 58, loc=(0, 0, 0.0), rot_deg=(0, 4, -2))
    kf_bone(rig, "Pelvis", 75, loc=(0, 0, 0.0), rot_deg=(0, 0, 0))

    kf_bone(rig, "Chest", 20, rot_deg=(-3, 5, -6))
    kf_bone(rig, "Chest", 56, rot_deg=(-2, 4, -4))
    kf_bone(rig, "Chest", 75, rot_deg=(0, 0, 0))

    kf_bone(rig, "Head", 18, rot_deg=(-4, -14, -6))
    kf_bone(rig, "Head", 36, rot_deg=(-4, 12, 6))
    kf_bone(rig, "Head", 56, rot_deg=(-4, -10, -4))
    kf_bone(rig, "Head", 75, rot_deg=(0, 0, 0))

    # Wide side-up friendly wave! (world-space Y raises right arm wide & high next to head!)
    kf_arm_world(rig, "UpperArm.L", 20, rx_deg=8, ry_deg=-16)
    kf_arm_world(rig, "Forearm.L", 20, rx_deg=18)
    kf_arm_world(rig, "UpperArm.L", 75, 0, 0, 0)
    kf_arm_world(rig, "Forearm.L", 75, 0, 0, 0)

    kf_arm_world(rig, "UpperArm.R", 18, rx_deg=14, ry_deg=118)
    kf_arm_world(rig, "UpperArm.R", 58, rx_deg=14, ry_deg=114)
    kf_arm_world(rig, "UpperArm.R", 75, 0, 0, 0)
    for f, ang in [(18, 12), (26, 46), (34, -8), (42, 46), (50, -6), (58, 34), (75, 0)]:
        kf_arm_world(rig, "Forearm.R", f, rx_deg=8, ry_deg=ang)
    for f, ang in [(18, 0), (26, 18), (34, -14), (42, 18), (50, -14), (58, 10), (75, 0)]:
        kf_arm_world(rig, "Hand.R", f, rx_deg=0, ry_deg=ang)

    for f, v in [(1, 0.0), (12, 1.0), (58, 1.0), (75, 0.0)]:
        kf_eye(eyes, "Happy", f, v)
    finish_clip(rig, eyes, ra, ea, "interact")

    # 4. DRAG (48 frames = 1.6s comic flailing loop)
    ra, ea = begin_clip(rig, eyes, "drag")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 49, scale=(0.001, 0.001, 0.001))
    for f in (1, 13, 25, 37, 49):
        p = ((f - 1) / 48.0) * 2.0 * math.pi
        sp, cp = math.sin(p), math.cos(p)
        kf_bone(rig, "Pelvis", f, loc=(0.014 * sp, 0.0, 0.05), rot_deg=(-10.0 + 4.0 * cp, 10.0 * sp, 8.0 * cp))
        kf_bone(rig, "Chest", f, rot_deg=(-7.0, -7.0 * sp, -5.0 * cp))
        kf_bone(rig, "Head", f, rot_deg=(-10.0 + 6.0 * sp, 12.0 * cp, -8.0 * sp))

        kf_bone(rig, "UpperArm.L", f, rot_deg=(-16.0 + 18.0 * sp, 0, -118.0 - 16.0 * cp))
        kf_bone(rig, "UpperArm.R", f, rot_deg=(-16.0 - 18.0 * sp, 0, 118.0 + 16.0 * cp))
        kf_bone(rig, "Forearm.L", f, rot_deg=(-20.0 + 16.0 * cp, 0, 0))
        kf_bone(rig, "Forearm.R", f, rot_deg=(-20.0 - 16.0 * cp, 0, 0))

        kf_bone(rig, "IK_Foot.L", f, loc=(0.015 * sp, 0.03 + 0.045 * sp, 0.035 + 0.025 * cp), rot_deg=(24.0 + 16.0 * sp, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(-0.015 * sp, 0.03 - 0.045 * sp, 0.035 - 0.025 * cp), rot_deg=(24.0 - 16.0 * sp, 0, 0))

    kf_eye(eyes, "Wide", 1, 1.0)
    kf_eye(eyes, "Wide", 25, 0.92)
    kf_eye(eyes, "Wide", 49, 1.0)
    finish_clip(rig, eyes, ra, ea, "drag")

    # 5. PICK_SNOW_AND_THROW (135 frames = 4.5s)
    ra, ea = begin_clip(rig, eyes, "pick_snow_and_throw")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 135, scale=(0.001, 0.001, 0.001))
    for b in ("Pelvis", "Chest", "Head", "UpperArm.L", "UpperArm.R", "Forearm.L", "Forearm.R", "Hand.R", "IK_Foot.L", "IK_Foot.R"):
        kf_bone(rig, b, 1, loc=(0, 0, 0), rot_deg=(0, 0, 0))
    kf_bone(rig, "SnowballBone", 1, loc=(0, 0, 0), scale=(0.001, 0.001, 0.001))

    # Crouch down to scoop snow
    kf_bone(rig, "Pelvis", 18, loc=(0, 0.02, -0.095), rot_deg=(22, 0, 0))
    kf_bone(rig, "Chest", 18, rot_deg=(22, 0, 0))
    kf_bone(rig, "Head", 18, rot_deg=(10, 0, 0))
    kf_bone(rig, "UpperArm.L", 18, rot_deg=(-54, 0, 12))
    kf_bone(rig, "UpperArm.R", 18, rot_deg=(-58, 0, -12))
    kf_bone(rig, "Forearm.L", 18, rot_deg=(-22, 0, 0))
    kf_bone(rig, "Forearm.R", 18, rot_deg=(-22, 0, 0))
    kf_bone(rig, "SnowballBone", 18, loc=(0.25, -0.20, -0.14), scale=(0.001, 0.001, 0.001))

    # Pat & form growing snowball
    for f, p in [(28, -1), (36, 1), (44, -1), (52, 0)]:
        kf_bone(rig, "Pelvis", f, loc=(0, 0.02, -0.092), rot_deg=(20, 0, 4 * p))
        kf_bone(rig, "UpperArm.L", f, rot_deg=(-62, 0, 20 + 8 * p))
        kf_bone(rig, "UpperArm.R", f, rot_deg=(-62, 0, -20 + 8 * p))
        kf_bone(rig, "Forearm.L", f, rot_deg=(-36, 0, 10 * p))
        kf_bone(rig, "Forearm.R", f, rot_deg=(-36, 0, -10 * p))
    kf_bone(rig, "SnowballBone", 26, loc=(0.25, -0.18, -0.06), scale=(0.40, 0.40, 0.40))
    kf_bone(rig, "SnowballBone", 52, loc=(0.26, -0.18, -0.02), scale=(1.05, 1.05, 1.05))

    # Rise holding snowball visibly out to the side, conspiratorial head tilt!
    kf_bone(rig, "Pelvis", 66, loc=(0, 0, 0.0), rot_deg=(0, 0, -14))
    kf_bone(rig, "Chest", 66, rot_deg=(-4, 0, -16))
    kf_bone(rig, "Head", 66, rot_deg=(4, 18, 16))
    kf_bone(rig, "Head", 86, rot_deg=(6, 16, 20))
    kf_bone(rig, "UpperArm.L", 66, rot_deg=(-20, 0, -24))
    kf_bone(rig, "Forearm.L", 66, rot_deg=(-24, 0, 0))
    kf_bone(rig, "UpperArm.R", 66, rot_deg=(-28, 0, 72))
    kf_bone(rig, "Forearm.R", 66, rot_deg=(-34, 0, 0))
    kf_bone(rig, "SnowballBone", 66, loc=(-0.05, -0.12, 0.16), scale=(1.10, 1.10, 1.10))

    # Wind right arm back to throw!
    kf_bone(rig, "Pelvis", 94, loc=(0, 0.02, -0.020), rot_deg=(0, 0, -30))
    kf_bone(rig, "Chest", 94, rot_deg=(-6, 0, -26))
    kf_bone(rig, "Head", 94, rot_deg=(4, 8, 48))
    kf_bone(rig, "UpperArm.R", 94, rot_deg=(48, 0, 96))
    kf_bone(rig, "Forearm.R", 94, rot_deg=(-38, 0, 0))
    kf_bone(rig, "UpperArm.L", 94, rot_deg=(-32, 0, -32))
    kf_bone(rig, "SnowballBone", 94, loc=(-0.12, 0.10, 0.25), scale=(1.10, 1.10, 1.10))

    # Throw toward camera! (release f105!)
    kf_bone(rig, "Pelvis", 105, loc=(0, -0.035, -0.015), rot_deg=(12, 0, 22))
    kf_bone(rig, "Chest", 105, rot_deg=(14, 0, 26))
    kf_bone(rig, "Head", 105, rot_deg=(-8, -4, -34))
    kf_bone(rig, "UpperArm.R", 105, rot_deg=(-86, 0, 48))
    kf_bone(rig, "Forearm.R", 105, rot_deg=(-8, 0, 0))
    kf_bone(rig, "UpperArm.L", 105, rot_deg=(24, 0, -24))
    kf_bone(rig, "SnowballBone", 104, loc=(0.04, -0.22, 0.26), scale=(1.10, 1.10, 1.10))
    kf_bone(rig, "SnowballBone", 114, loc=(0.14, -1.65, 0.42), scale=(1.15, 1.15, 1.15))
    kf_bone(rig, "SnowballBone", 115, loc=(0.14, -1.65, 0.42), scale=(0.001, 0.001, 0.001))

    # Smug happy bounce back to idle
    kf_bone(rig, "Pelvis", 120, loc=(0, 0, 0.024), rot_deg=(-4, 0, 0))
    kf_bone(rig, "Pelvis", 135, loc=(0, 0, 0), rot_deg=(0, 0, 0))
    kf_bone(rig, "Chest", 120, rot_deg=(-4, 0, 0))
    kf_bone(rig, "Chest", 135, rot_deg=(0, 0, 0))
    kf_bone(rig, "Head", 120, rot_deg=(-4, -8, 0))
    kf_bone(rig, "Head", 135, rot_deg=(0, 0, 0))
    for b in ("UpperArm.R", "Forearm.R", "UpperArm.L", "Forearm.L"):
        kf_bone(rig, b, 135, rot_deg=(0, 0, 0))

    for f, v in [(1, 0.0), (54, 0.0), (64, 1.0), (108, 1.0), (114, 0.0), (135, 0.0)]:
        kf_eye(eyes, "Angry", f, v)
    for f, v in [(110, 0.0), (118, 1.0), (128, 1.0), (135, 0.0)]:
        kf_eye(eyes, "Happy", f, v)
    finish_clip(rig, eyes, ra, ea, "pick_snow_and_throw")

    # 6. SECRET_HUSS (90 frames = 3.0s crisp readable hype dance!)
    ra, ea = begin_clip(rig, eyes, "secret_huss")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 90, scale=(0.001, 0.001, 0.001))
    for b in ("Pelvis", "Chest", "Head", "UpperArm.L", "UpperArm.R", "Forearm.L", "Forearm.R", "IK_Foot.L", "IK_Foot.R"):
        kf_bone(rig, b, 1, loc=(0, 0, 0), rot_deg=(0, 0, 0))

    beats = [
        (12, -0.042, 0.025, -12, -10, (12, -128, 0), (14, 34, 0),   (14, 18, 0),  (20, -24, 0), 0.0,   0.052),
        (26,  0.042, 0.042,  12,  10, (14, -34, 0),  (12, 128, 0),  (20, 24, 0),  (14, -18, 0), 0.052, 0.0),
        (40, -0.025, 0.032, -10,  -8, (18, -124, 0), (18, 124, 0),  (16, 22, 0),  (16, -22, 0), 0.0,   0.0),
        (52,  0.000, 0.058,   0, 170, (12, -98, 0),  (12, 98, 0),   (18, 10, 0),  (18, -10, 0), 0.025, 0.025),
        (64,  0.000, 0.028,   0, 355, (14, -118, 0), (10, 32, 0),   (18, 22, 0),  (20, -24, 0), 0.0,   0.0),
        (74,  0.000, 0.000,  -8, 360, (10, -28, 0),  (14, 132, 0),  (16, 18, 0),  (14, -16, 0), 0.0,   0.0),
        (90,  0.000, 0.000,   0, 360, (0, 0, 0),     (0, 0, 0),     (0, 0, 0),    (0, 0, 0),    0.0,   0.0),
    ]
    for f, lx, lz, roll, yaw, arm_l, arm_r, fa_l, fa_r, fl_z, fr_z in beats:
        kf_bone(rig, "Pelvis", f, loc=(lx, 0, lz), rot_deg=(0, roll, yaw))
        kf_bone(rig, "Chest", f, rot_deg=(-5 if f < 76 else 0, -roll * 0.6, 0))
        kf_bone(rig, "Head", f, rot_deg=(-4 if f < 76 else 0, roll * 1.1, 0))
        kf_arm_world(rig, "UpperArm.L", f, *arm_l)
        kf_arm_world(rig, "UpperArm.R", f, *arm_r)
        kf_arm_world(rig, "Forearm.L", f, *fa_l)
        kf_arm_world(rig, "Forearm.R", f, *fa_r)
        kf_bone(rig, "IK_Foot.L", f, loc=(0, 0, fl_z), rot_deg=(-12 if fl_z > 0 else 0, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0, 0, fr_z), rot_deg=(-12 if fr_z > 0 else 0, 0, 0))

    for f, v in [(1, 0.0), (10, 1.0), (48, 1.0), (54, 0.0), (90, 0.0)]:
        kf_eye(eyes, "Smirk", f, v)
    for f, v in [(48, 0.0), (56, 1.0), (66, 0.0)]:
        kf_eye(eyes, "Wide", f, v)
    for f, v in [(64, 0.0), (72, 1.0), (86, 1.0), (90, 0.0)]:
        kf_eye(eyes, "Happy", f, v)
    finish_clip(rig, eyes, ra, ea, "secret_huss")

    # ------------------------------------------------------------------
    # 7. TYPING (72 frames = 2.4s expressive peeking & realistic multi-tap typing!)
    #    Pelvis local axes: +X=Right, +Y=UP, +Z=Back
    # ------------------------------------------------------------------
    ra, ea = begin_clip(rig, eyes, "typing")
    # Sequence of crisp alternating hand taps + subtle Enter slap around f48!
    # (f, head_pitch, head_yaw, head_roll, ul_rx, ul_ry, ur_rx, ur_ry, fl_rx, fl_ry, fr_rx, fr_ry, kb_z)
    type_keys = [
        (1,  -6,  -8,   6, -48, 12, -56, -12, -32, 16, -20, -18, 0.000),
        (7,  -8,  -4,   7, -58, 14, -44, -10, -18, 14, -36, -16, 0.004),
        (13, -7,   2,   5, -42, 10, -60, -14, -38, 18, -16, -14, 0.001),
        (19, -5,   8,  -4, -56, 16, -46, -16, -22, 12, -34, -18, 0.005),
        (25, -7,  10,  -6, -45, 11, -59, -11, -36, 16, -17, -15, 0.002),
        (31, -8,   4,  -5, -59, 13, -44, -15, -18, 14, -38, -16, 0.005),
        (37, -6,  -4,   4, -44, 15, -58, -12, -35, 18, -19, -14, 0.001),
        # Quick playful reach to slap the Enter key with right hand!
        (45, -10, -10,  8, -46, 14, -68, -28, -32, 16, -12, -10, 0.008),
        (51, -4,  -6,   5, -52, 12, -46, -14, -22, 14, -36, -18, 0.000),
        (58, -7,   4,  -4, -58, 14, -48, -12, -18, 16, -32, -16, 0.004),
        (65, -8,   2,   2, -44, 11, -58, -13, -36, 14, -18, -15, 0.002),
        (73, -6,  -8,   6, -48, 12, -56, -12, -32, 16, -20, -18, 0.000),
    ]
    for f, hp, hy, hr, ulx, uly, urx, ury, flx, fly, frx, fry, kbz in type_keys:
        bob = 0.008 * math.sin((f - 1) / 72.0 * 2.0 * math.pi * 2.0)
        kf_bone(rig, "Pelvis", f, loc=(0.0, -0.018 + bob, 0.0), rot_deg=(6.0, 0.0, 0.0))
        kf_bone(rig, "Chest", f, rot_deg=(7.0, 0.0, 0.3 * hy))
        kf_bone(rig, "Head", f, rot_deg=(hp, hy, hr))
        kf_arm_world(rig, "UpperArm.L", f, rx_deg=ulx, ry_deg=uly)
        kf_arm_world(rig, "UpperArm.R", f, rx_deg=urx, ry_deg=ury)
        kf_arm_world(rig, "Forearm.L", f, rx_deg=flx, ry_deg=fly)
        kf_arm_world(rig, "Forearm.R", f, rx_deg=frx, ry_deg=fry)
        kf_bone(rig, "KeyboardBone", f, loc=(0.0, kbz, 0.0), scale=(1.0, 1.0, 1.0))
        kf_bone(rig, "IK_Foot.L", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))

    # Playful focused scanning eyes: Smirk -> Happy pop right on Enter slap!
    for f, v in [(1, 0.65), (36, 0.85), (44, 0.0), (54, 0.0), (62, 0.65), (73, 0.65)]:
        kf_eye(eyes, "Smirk", f, v)
    for f, v in [(1, 0.0), (40, 0.0), (47, 0.95), (53, 0.70), (62, 0.0), (73, 0.0)]:
        kf_eye(eyes, "Happy", f, v)
    finish_clip(rig, eyes, ra, ea, "typing")

    # ------------------------------------------------------------------
    # 8. BOXING_IDLE (40 frames = 1.33s bouncy upright boxer guard stance loop!)
    #    Note: Pelvis local axes: +X = Right, +Y = UP (world Z), +Z = Back (world Y)
    # ------------------------------------------------------------------
    ra, ea = begin_clip(rig, eyes, "boxing_idle")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 41, scale=(0.001, 0.001, 0.001))
    for f in (1, 11, 21, 31, 41):
        p = ((f - 1) / 40.0) * 2.0 * math.pi
        sp, cp = math.sin(p), math.cos(p)
        bob_up = abs(sp) * 0.022 - 0.028
        kf_bone(rig, "Pelvis", f, loc=(0.022 * cp, bob_up, 0.0), rot_deg=(4.0, -14.0 + 6.0 * sp, 3.0 * cp))
        kf_bone(rig, "Chest", f, rot_deg=(3.0, 8.0 - 5.0 * sp, -2.0 * cp))
        kf_bone(rig, "Head", f, rot_deg=(-4.0, 6.0, 3.0 * cp))
        # High tight boxing guard framing visor!
        kf_arm_world(rig, "UpperArm.L", f, rx_deg=-68.0 + 8.0 * sp, ry_deg=22.0)
        kf_arm_world(rig, "UpperArm.R", f, rx_deg=-64.0 - 8.0 * sp, ry_deg=-22.0)
        kf_arm_world(rig, "Forearm.L", f, rx_deg=-76.0 - 10.0 * cp, ry_deg=-18.0)
        kf_arm_world(rig, "Forearm.R", f, rx_deg=-80.0 + 10.0 * cp, ry_deg=18.0)
        kf_bone(rig, "IK_Foot.L", f, loc=(0.0, -0.04, max(0.0, sp) * 0.018), rot_deg=(0, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0.0,  0.04, max(0.0, -sp) * 0.018), rot_deg=(0, 0, 0))
    kf_eye(eyes, "Angry", 1, 0.85)
    kf_eye(eyes, "Angry", 21, 1.0)
    kf_eye(eyes, "Angry", 41, 0.85)
    finish_clip(rig, eyes, ra, ea, "boxing_idle")

    # ------------------------------------------------------------------
    # 9. BOXING_PUNCH (32 frames = 1.07s crisp upright 1-2 combo punch at camera!)
    # ------------------------------------------------------------------
    ra, ea = begin_clip(rig, eyes, "boxing_punch")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 32, scale=(0.001, 0.001, 0.001))
    # (f, px, py_up, pz_back, pr(pitch,yaw,roll), cr, hr, ul, ur, fl, fr)
    punch_frames = [
        (1,  0.00, -0.025,  0.00, (4, -12, 0), (3, 8, 0),   (-4, 4, 0),   (-68, 22), (-64, -22), (-76, -18), (-80, 18)),
        (8,  0.01, -0.010, -0.03, (6,  24, 0), (5, 22, 0),  (-6, -34, 0), (-92, 6),  (-54, -26), (-8, 0),    (-88, 22)),
        (14, 0.00, -0.025,  0.00, (4,  -4, 0), (3, -4, 0),  (-4, 6, 0),   (-64, 24), (-64, -24), (-78, -18), (-82, 18)),
        (21,-0.01, -0.010, -0.03, (6, -28, 0), (5, -24, 0), (-6, 38, 0),  (-54, 26), (-96, -6),  (-88, -22), (-6, 0)),
        (32, 0.00, -0.025,  0.00, (4, -12, 0), (3, 8, 0),   (-4, 4, 0),   (-68, 22), (-64, -22), (-76, -18), (-80, 18)),
    ]
    for f, px, py, pz, pr, cr, hr, ul, ur, fl, fr in punch_frames:
        kf_bone(rig, "Pelvis", f, loc=(px, py, pz), rot_deg=pr)
        kf_bone(rig, "Chest", f, rot_deg=cr)
        kf_bone(rig, "Head", f, rot_deg=hr)
        kf_arm_world(rig, "UpperArm.L", f, rx_deg=ul[0], ry_deg=ul[1])
        kf_arm_world(rig, "UpperArm.R", f, rx_deg=ur[0], ry_deg=ur[1])
        kf_arm_world(rig, "Forearm.L", f, rx_deg=fl[0], ry_deg=fl[1])
        kf_arm_world(rig, "Forearm.R", f, rx_deg=fr[0], ry_deg=fr[1])
        kf_bone(rig, "IK_Foot.L", f, loc=(0, -0.04, 0), rot_deg=(0, 0, 0))
        kf_bone(rig, "IK_Foot.R", f, loc=(0, 0.04, 0), rot_deg=(0, 0, 0))
    kf_eye(eyes, "Angry", 1, 1.0)
    kf_eye(eyes, "Smirk", 14, 0.8)
    kf_eye(eyes, "Angry", 21, 1.0)
    kf_eye(eyes, "Angry", 32, 0.85)
    finish_clip(rig, eyes, ra, ea, "boxing_punch")

    # ------------------------------------------------------------------
    # 10. BOXING_HIT (22 frames = 0.73s funny upright recoil stagger!)
    # ------------------------------------------------------------------
    ra, ea = begin_clip(rig, eyes, "boxing_hit")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 22, scale=(0.001, 0.001, 0.001))
    hit_frames = [
        (1,  0.00, -0.02, 0.00, (0, 0, 0),      (0, 0, 0),    (-4, 0, 0),    (-68, 22), (-68, -22)),
        (6, -0.03, -0.03, 0.06, (-14, 14, 8),   (-16, 12, 8), (-22, -16, 18),(-24, -68),(-24, 68)),
        (13, 0.01, -0.02, 0.02, (-6, -8, -4),   (-6, -6, -4), (-10, 10, -8), (-48, -28),(-48, 28)),
        (22, 0.00, -0.02, 0.00, (4, -12, 0),    (3, 8, 0),    (-4, 4, 0),    (-68, 22), (-64, -22)),
    ]
    for f, lx, ly, lz, pr, cr, hr, ul, ur in hit_frames:
        kf_bone(rig, "Pelvis", f, loc=(lx, ly, lz), rot_deg=pr)
        kf_bone(rig, "Chest", f, rot_deg=cr)
        kf_bone(rig, "Head", f, rot_deg=hr)
        kf_arm_world(rig, "UpperArm.L", f, rx_deg=ul[0], ry_deg=ul[1])
        kf_arm_world(rig, "UpperArm.R", f, rx_deg=ur[0], ry_deg=ur[1])
        kf_arm_world(rig, "Forearm.L", f, rx_deg=-35, ry_deg=0)
        kf_arm_world(rig, "Forearm.R", f, rx_deg=-35, ry_deg=0)
    kf_eye(eyes, "Wide", 1, 0.0)
    kf_eye(eyes, "Wide", 5, 1.0)
    kf_eye(eyes, "Wide", 15, 0.8)
    kf_eye(eyes, "Wide", 22, 0.0)
    finish_clip(rig, eyes, ra, ea, "boxing_hit")

    # ------------------------------------------------------------------
    # 11. DEFEAT (96 frames = 3.2s comical KO wobble -> dizzy sit slump!)
    # ------------------------------------------------------------------
    ra, ea = begin_clip(rig, eyes, "defeat")
    kf_bone(rig, "KeyboardBone", 1, scale=(0.001, 0.001, 0.001))
    kf_bone(rig, "KeyboardBone", 96, scale=(0.001, 0.001, 0.001))
    # (f, px, py_up, pz_back, pr(pitch,yaw,roll), cr, hr, ul, ur)
    ko_frames = [
        (1,   0.00,  0.00, 0.00, (0, 0, 0),       (0, 0, 0),    (0, 0, 0),      (-20, 0),   (-20, 0)),
        (14, -0.04, -0.02, 0.05, (-14, 18, -10),  (-14, 10, -8),(-18, -18, 16),  (-18, -72), (-18, 72)),
        (28,  0.05, -0.03, 0.04, (-6, -22, 12),   (-4, -14, 10),(-10, 22, -16),  (-10, -52), (-26, 62)),
        (44, -0.03, -0.05, 0.06, (-10, 14, -10),  (6, 8, -8),   (10, -14, 12),   (-12, -32), (-12, 32)),
        # Dramatically sits flat down dizzy on the snowdrift! (py_up = -0.175!)
        (64,  0.00, -0.175, 0.03, (-8, 0, 0),     (20, 0, 0),   (18, 14, 10),    (8, -32),   (8, 32)),
        (78,  0.00, -0.165, 0.03, (-6, 4, 2),     (22, 4, 2),   (20, -12, -10),  (10, -36),  (10, 36)),
        (96,  0.00, -0.174, 0.03, (-8, 0, 0),     (24, 0, 0),   (22, 14, 10),    (12, -38),  (12, 38)),
    ]
    for f, lx, ly, lz, pr, cr, hr, ul, ur in ko_frames:
        kf_bone(rig, "Pelvis", f, loc=(lx, ly, lz), rot_deg=pr)
        kf_bone(rig, "Chest", f, rot_deg=cr)
        kf_bone(rig, "Head", f, rot_deg=hr)
        kf_arm_world(rig, "UpperArm.L", f, rx_deg=ul[0], ry_deg=ul[1])
        kf_arm_world(rig, "UpperArm.R", f, rx_deg=ur[0], ry_deg=ur[1])
        kf_arm_world(rig, "Forearm.L", f, rx_deg=-10 if f < 55 else -4, ry_deg=0)
        kf_arm_world(rig, "Forearm.R", f, rx_deg=-10 if f < 55 else -4, ry_deg=0)
        if f >= 58:
            kf_bone(rig, "IK_Foot.L", f, loc=(0.04, -0.13, 0.02), rot_deg=(-48, 0, 14))
            kf_bone(rig, "IK_Foot.R", f, loc=(-0.04, -0.13, 0.02), rot_deg=(-48, 0, -14))
        else:
            kf_bone(rig, "IK_Foot.L", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))
            kf_bone(rig, "IK_Foot.R", f, loc=(0, 0, 0), rot_deg=(0, 0, 0))
    for f, v in [(1, 0.0), (10, 1.0), (40, 1.0), (54, 0.0)]:
        kf_eye(eyes, "Wide", f, v)
    for f, v in [(48, 0.0), (62, 0.92), (96, 0.92)]:
        kf_eye(eyes, "Blink", f, v)
    finish_clip(rig, eyes, ra, ea, "defeat")

    reset_pose(rig)
    reset_eyes(eyes)


# ---------------------------------------------------------------------------
# Studio Lighting & Multi-view Render Verification
# ---------------------------------------------------------------------------
def setup_studio_lighting(scene):
    engines = bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys()
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    vts = [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items]
    scene.view_settings.view_transform = "AgX" if "AgX" in vts else "Filmic"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.34, 0.37, 0.42, 1.0)
        bg.inputs["Strength"].default_value = 1.25

    def add_area(name, loc, target, energy, color, size):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(lo)

    add_area("KeyLight", (-2.0, -2.5, 2.5), (0, 0, 0.50), 105.0, (0.98, 0.99, 1.0), 2.2)
    add_area("FillLight", (2.4, -1.8, 1.5), (0, 0, 0.48), 68.0, (0.86, 0.94, 1.0), 2.6)
    add_area("RimLight", (0.6, 2.5, 2.0), (0, 0, 0.52), 130.0, (0.68, 0.93, 1.0), 1.8)

    cd = bpy.data.cameras.new("VerifyCam")
    cd.lens = 60.0
    cam = bpy.data.objects.new("VerifyCam", cd)
    bpy.context.scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def point_cam(cam, loc, target):
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()


def render_verification_shots(scene, cam, rig, eyes):
    for obj in (rig, eyes.data.shape_keys):
        if obj.animation_data:
            obj.animation_data.action = None
            for tr in obj.animation_data.nla_tracks:
                tr.mute = True
    reset_pose(rig)
    reset_eyes(eyes)

    shots = [
        ("turnaround_front.png", (0.0, -2.35, 0.52), (0.0, 0.0, 0.50), True),
        ("turnaround_side.png", (-2.35, 0.0, 0.52), (0.0, 0.0, 0.50), True),
        ("turnaround_back.png", (0.0, 2.35, 0.52), (0.0, 0.0, 0.50), True),
        ("turnaround_34.png", (-1.55, -1.85, 0.72), (0.0, 0.0, 0.49), False),
    ]
    for fname, loc, tgt, ortho in shots:
        cam.data.type = "ORTHO" if ortho else "PERSP"
        if ortho:
            cam.data.ortho_scale = 1.24
        point_cam(cam, loc, tgt)
        scene.render.filepath = os.path.join(RENDER_DIR, fname)
        bpy.ops.render.render(write_still=True)

    cam.data.type = "PERSP"
    point_cam(cam, (-1.20, -2.10, 0.68), (0.0, 0.0, 0.48))
    pose_shots = [
        ("pose_walk.png", "walk", 9),
        ("pose_interact.png", "interact", 34),
        ("pose_drag.png", "drag", 13),
        ("pose_snow_aim.png", "pick_snow_and_throw", 72),
        ("pose_snow_throw.png", "pick_snow_and_throw", 106),
        ("pose_secret_huss.png", "secret_huss", 40),
        ("pose_typing.png", "typing", 17),
        ("pose_boxing_idle.png", "boxing_idle", 11),
        ("pose_boxing_punch.png", "boxing_punch", 21),
        ("pose_defeat.png", "defeat", 90),
    ]
    # Hide boxing gloves for non-boxing shots, show them for boxing shots!
    gloves_objs = [bpy.data.objects.get("Robot_BoxingGlove_L"), bpy.data.objects.get("Robot_BoxingGlove_R")]
    hat_obj = bpy.data.objects.get("Robot_SantaHat")
    kb_obj = bpy.data.objects.get("Robot_MiniKeyboard")
    for fname, clip_name, frame in pose_shots:
        show_gloves = clip_name in ("boxing_idle", "boxing_punch", "boxing_hit", "defeat")
        for g in gloves_objs:
            if g:
                g.hide_render = not show_gloves
        if hat_obj:
            hat_obj.hide_render = (clip_name not in ("typing", "boxing_idle"))
        if kb_obj:
            kb_obj.hide_render = (clip_name != "typing")
        for holder in (rig, eyes.data.shape_keys):
            for tr in holder.animation_data.nla_tracks:
                tr.mute = tr.name != clip_name
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        scene.render.filepath = os.path.join(RENDER_DIR, fname)
        bpy.ops.render.render(write_still=True)

    # Restore all visible before leaving
    for g in gloves_objs:
        if g: g.hide_render = False
    if hat_obj: hat_obj.hide_render = False
    if kb_obj: kb_obj.hide_render = False

    for holder in (rig, eyes.data.shape_keys):
        for tr in holder.animation_data.nla_tracks:
            tr.mute = True
    reset_pose(rig)
    reset_eyes(eyes)
    scene.frame_set(1)


def export_glb(rig, eyes):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.objects:
        if obj.type in ("MESH", "ARMATURE"):
            obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    for holder in (rig, eyes.data.shape_keys):
        holder.animation_data.action = None
        for tr in holder.animation_data.nla_tracks:
            tr.mute = False

    export_kwargs = dict(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_force_sampling=True,
        export_frame_range=False,
        export_optimize_animation_size=True,
        export_def_bones=True,
    )
    valid_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    bpy.ops.export_scene.gltf(**{k: v for k, v in export_kwargs.items() if k in valid_props})
    print(f"[EXPORT] Saved GLB to: {GLB_PATH} ({os.path.getsize(GLB_PATH):,} bytes)")
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.data.calc_loop_triangles()
            total_tris += len(obj.data.loop_triangles)
    print(f"[STATS] Total triangles: {total_tris:,}")


def main():
    print("=== Building Chibi Desktop Robot v2 in Blender ===")
    scene = clear_scene()
    textures = generate_textures()
    mats = make_materials(textures)

    col_robot = create_collection("ChibiRobot")
    helmet_parts = build_helmet_and_visor(mats, col_robot)
    eyes = build_eyes_with_shapekeys(mats, col_robot)
    torso = build_neck_and_torso(mats, col_robot)
    limbs = build_arms_and_legs(mats, col_robot)
    snowball = build_snowball_prop(mats, col_robot)
    santa_hat = build_santa_hat(mats, col_robot)
    gloves = build_boxing_gloves(limbs, mats, col_robot)
    keyboard = build_mini_keyboard_prop(mats, col_robot)

    rig = build_armature(limbs, col_robot)
    bind_all_parts(rig, helmet_parts, eyes, torso, limbs, snowball, santa_hat, gloves, keyboard)
    build_all_animations(rig, eyes)

    cam = setup_studio_lighting(scene)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"[SAVE] Saved .blend to: {BLEND_PATH}")
    export_glb(rig, eyes)

    if os.environ.get("SKIP_RENDERS") != "1":
        # Render Santa Hat showcase turnaround too!
        santa_hat.hide_render = False
        gloves["L"].hide_render = True
        gloves["R"].hide_render = True
        render_verification_shots(scene, cam, rig, eyes)
        print(f"[RENDER] Verification shots saved in: {RENDER_DIR}")
    print("=== DONE ===")


if __name__ == "__main__":
    main()
