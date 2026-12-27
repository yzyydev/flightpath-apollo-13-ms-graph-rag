"""Schematic external views for Nine Seconds. Run with Blender 5.2 from the repo root.

Distances in metres. The spacecraft stack runs along +X, from the SPS engine
to the lunar module. No meshes, pictures or textures are downloaded.
"""

import json
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

args = sys.argv[sys.argv.index("--") + 1 :]
sequence = args[0]
frame0, frame1 = int(args[1]), int(args[2])
width = int(args[3]) if len(args) > 3 else 1800
samples = int(args[4]) if len(args) > 4 else 6
out = Path(args[5] if len(args) > 5 else "artifacts/nine") / sequence
out.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.threads_mode = "FIXED"
sc.render.threads = 4
sc.render.engine = "CYCLES"
sc.cycles.samples = samples
sc.cycles.use_denoising = bpy.app.version >= (5, 0, 0)
sc.cycles.use_adaptive_sampling = False
sc.cycles.max_bounces = 2
sc.cycles.diffuse_bounces = 1
sc.cycles.glossy_bounces = 2
sc.cycles.sample_clamp_indirect = 1.5
sc.cycles.sample_clamp_direct = 12
sc.cycles.seed = 13
sc.render.use_persistent_data = True
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.compression = 68
sc.render.resolution_percentage = 100
sc.render.resolution_x = width
sc.render.resolution_y = round(width * (0.68 if sequence == "orbit" else 0.80))
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.world = bpy.data.worlds.new("Sky")
if bpy.app.version < (5,):
    sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.075, 0.075, 0.075, 1)
rand = random.Random(13)
pi = math.pi
cos, sin = math.cos, math.sin
tau = pi * 2
V = Vector
X, Y, Z = [V(p) for p in [(1, 0, 0), (0, 1, 0), (0, 0, 1)]]


def rad(a):
    return -Y * cos(a) + Z * sin(a)


def pos(x, r, a):
    return X * x + rad(a) * r


def color(v):
    return (v, v, v, 1)


materials = []


def material(name, value, metal=0.6, rough=0.39, grain=0):
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5,):
        m.use_nodes = True
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    p = nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = color(value)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if grain:
        coord = nodes.new("ShaderNodeTexCoord")
        n = nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = grain
        n.inputs["Detail"].default_value = 3
        n.inputs["Roughness"].default_value = 0.67
        link(coord.outputs["Object"], n.inputs["Vector"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.75 if grain < 40 else 0.43
        bump.inputs["Distance"].default_value = 0.14 if grain < 40 else 0.005
        link(n.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs["Normal"], p.inputs["Normal"])
    materials.append(m)
    return len(materials) - 1


silver = material("machined alloy", 0.5, 0.75, 0.30)
plate = material("painted metal", 0.38, 0.38, 0.32, 84)
panel = material("cladding", 0.56, 0.36, 0.33, 70)
ivory = material("radiator", 0.83, 0.21, 0.38)
ash = material("dust", 0.21, 0.56, 0.45)
graphite = material("engine bell", 0.072, 0.42, 0.49, 62)
dark = material("rubber", 0.023, 0.32, 0.56)
night = material("aperture", 0.005, 0.09, 0.55)
black = material("anodized", 0.042, 0.7, 0.27)
steel = material("steel", 0.74, 0.90, 0.25, 105)
glass = material("recessed glazing", 0.037, 0.98, 0.12)
foil = material("insulation", 0.48, 0.91, 0.26, 16)
crinkle = material("dark insulation", 0.16, 0.85, 0.39, 11)
bright = material("reflector", 0.88, 0.75, 0.26)
metal = material("hatch", 0.32, 0.82, 0.39, 77)
mm = [panel, ivory, plate, ash, silver, bright]

# Static parts share a single mesh. Rings use separate caps for crisp normals.
vertices = []
faces = []
ids = []
smoothed = []


def shape(points, polys, mat, smooth=False):
    offset = len(vertices)
    vertices.extend(points)
    for i, poly in enumerate(polys):
        faces.append(tuple(offset + j for j in poly))
        ids.append(mat if isinstance(mat, int) else mat[i % len(mat)])
        smoothed.append(smooth)


def bake(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for m in materials:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", ids)
    mesh.polygons.foreach_set("use_smooth", smoothed)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    sc.collection.objects.link(obj)
    vertices.clear()
    faces.clear()
    ids.clear()
    smoothed.clear()
    return obj


def sheet(mat, *points):
    shape(points, [range(len(points))], mat)


def sleeve(r1, r2, mat, smooth=False, loop=True):
    n = len(r1)
    shape(
        r1 + r2,
        [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n if loop else n - 1)],
        mat,
        smooth,
    )


def tube(a, b, r, mat, s=None, n=12, cap=True, flat=False, angle=0):
    a = V(a)
    b = V(b)
    axis = (b - a).normalized()
    u = (Y if abs(axis.dot(Y)) < 0.83 else Z).cross(axis).normalized()
    v = axis.cross(u)
    rings = [u * cos(tau * i / n + angle) + v * sin(tau * i / n + angle) for i in range(n)]
    aa = [a + d * r for d in rings]
    bb = [b + d * (r if s is None else s) for d in rings]
    sleeve(aa, bb, mat, not flat)
    if cap:
        c = mat if isinstance(mat, int) else mat[0]
        sheet(c, *aa[::-1])
        sheet(c, *bb)


def cyl(xa, xb, r, mat, s=None, n=96, cap=True, flat=False):
    tube((xa, 0, 0), (xb, 0, 0), r, mat, s, n, cap, flat)


def box(c, a, b, d, mat):
    c = V(c)
    points = [
        c + (a * u + b * v + d * w) * 0.5
        for w in (-1, 1)
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    shape(
        points,
        [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
        mat,
    )


def tile(x, r, a, l, w, d, mat):
    box(pos(x, r, a), X * l, rad(a - pi / 2) * w, rad(a) * d, mat)


def rib(x, r, a, h, w, mat, n=12):
    tube(pos(x, r, a), pos(x, r + h, a), w, mat, n=n)


def wrap(xa, xb, r, aa, ab, mat, s=None, n=18):
    angles = [aa + (ab - aa) * i / n for i in range(n + 1)]
    sleeve(
        [pos(xa, r, t) for t in angles],
        [pos(xb, r if s is None else s, t) for t in angles],
        mat,
        True,
        False,
    )


def thruster(c, axis, m=1):
    for a, b, r, s, mat in [
        (0, 0.087, 0.067, 0.067, bright),
        (0.087, 0.146, 0.069, 0.069, black),
        (0.146, 0.29, 0.059, 0.11, graphite),
        (0.29, 0.309, 0.115, 0.115, steel),
        (0.309, 0.311, 0.096, 0.096, night),
    ]:
        tube(c + axis * a * m, c + axis * b * m, r * m, mat, s * m, 16)


def quad(x, r, a):
    tile(x, r, a, 0.53, 0.42, 0.16, silver)
    tile(x, r + 0.162, a, 0.38, 0.34, 0.23, panel)
    tile(x, r + 0.295, a, 0.25, 0.28, 0.05, metal)
    for i in (-1, 1):
        thruster(pos(x + i * 0.17, r + 0.19, a), X * i)
        thruster(pos(x, r + 0.19, a) + rad(a + pi / 2) * 0.14 * i, rad(a + pi / 2) * i)
    for k in (-1, 1):
        tile(x + k * 0.32, r - 0.02, a, 0.09, 0.38, 0.071, plate)
        for j in (-1, 1):
            rib(x + k * 0.32, r + 0.012, a + j * 0.058, 0.023, 0.02, dark, 8)


def service():
    # Service propulsion engine, nozzle ribs and gimbal architecture.
    cyl(-8.57, -8.51, 1.235, ash, 1.237, cap=False)
    cyl(-8.575, -8.565, 1.236, silver, 1.195, cap=False)
    cyl(-8.56, -8.11, 1.195, dark, 1.087, cap=False)
    cyl(-8.11, -7.95, 1.088, night, 0.99, cap=False)
    cyl(-7.95, -7.48, 0.99, night, 0.862, cap=False)
    cyl(-7.48, -7.018, 0.862, night, 0.658, cap=False)
    cyl(-7.021, -7.005, 0.676, night)
    for i in range(8):
        cyl(-8.54 + i * 0.035, -8.535 + i * 0.035, 1.189 - 0.0084 * i, black, cap=False)

    def radius(u):
        return 1.235 - 0.29 * u - 0.64 * u * u

    for j in range(10):
        f = j / 10
        g = f + 0.1
        cyl(
            -8.52 + 2.10 * f,
            -8.52 + 2.10 * g,
            radius(f),
            graphite if j < 6 else metal,
            radius(g),
            cap=False,
        )
        if j in [0, 4, 5, 6, 8, 9]:
            cyl(
                -8.535 + 2.10 * f,
                -8.50 + 2.10 * f,
                radius(f) + 0.017,
                ash if j < 5 else silver,
                cap=False,
            )
    for i in range(90):
        a = tau * i / 90
        tube(pos(-7.396, 0.908, a), pos(-7.112, 0.787, a), 0.009, black, n=5)
    cyl(-6.48, -6.11, 0.36, black, 0.65)
    for i in range(19):
        t = i / 19
        cyl(-6.88 + 0.77 * t, -6.861 + 0.77 * t, 0.66 + 0.26 * t, silver if i % 4 == 0 else ash)
    cyl(-6.16, -5.92, 1.56, metal, 1.94)
    cyl(-5.96, -5.89, 1.946, bright)
    for j in range(36):
        a = tau * j / 36
        tile(-6.018, 1.84, a, 0.196, 0.24, 0.14, rand.choice([silver, ash, black, plate]))
        tile(-6.15, 1.51, a, 0.13, 0.22, 0.115, metal)
        tube(pos(-6.26, 1.25, a), pos(-5.93, 1.92, a), 0.017, steel)
    cyl(-5.90, -1.69, 1.42, black)
    # Bay four, open after the accident. Internal shelves, insulation and tanks.
    for a in [-0.33, 0.68]:
        tile(-3.9, 1.67, a, 4.12, 0.11, 0.44, crinkle)
        tile(-3.9, 1.928, a, 4.12, 0.053, 0.058, bright)
    for j in range(2):
        a = -0.06 + j * 0.48
        for i in range(4):
            x = -4.82 + i * 0.83
            m = rand.choice([crinkle, ash, dark, metal, black])
            tile(x, 1.468, a, 0.77, 0.57, 0.21, m)
            for k in range(6):
                tile(
                    x - 0.30 + k * 0.12,
                    1.583,
                    a,
                    0.071,
                    0.45,
                    0.08,
                    rand.choice([crinkle, ash, metal, black]),
                )
            if i in (0, 1):
                rib(x, 1.575, a, 0.084, 0.307, black)
                rib(x, 1.652, a, 0.063, 0.272, silver if j else ash)
                rib(x, 1.712, a, 0.064, 0.13, crinkle)
    for i in range(56):
        x = rand.uniform(-5.3, -1.96)
        a = rand.uniform(-0.24, 0.6)
        tube(
            pos(x, 1.72, a),
            pos(min(-1.73, x + rand.uniform(0.07, 1.02)), 1.744, a + 0.05),
            rand.uniform(0.004, 0.019),
            rand.choice([silver, black, steel, ash]),
            n=6,
        )
    for x in (-5.35, -3.59, -2.14):
        wrap(x - 0.035, x + 0.035, 1.87, -0.36, 0.71, metal)
        for a in [-0.17, 0.57]:
            tile(x, 1.72, a, 0.14, 0.12, 0.43, silver)
    tube(pos(-5.68, 1.82, 0.52), pos(-3.58, 1.847, 0.29), 0.032, steel)
    tube(pos(-5.55, 1.83, -0.2), pos(-4.83, 1.85, 0.32), 0.041, ash)
    # Radial bulkheads under the missing panel.
    for i in range(6):
        a = -0.34 + tau * i / 6
        if i:
            wrap(-5.89, -1.76, 1.94, a + 0.005, a + pi / 3 - 0.004, plate if i % 2 else panel, n=34)
            for j in range(3):
                x = -5.73 + j * 1.27
                wrap(x, x + 0.016, 1.943, a + 0.011, a + pi / 3 - 0.022, ash, n=25)
            for k in range(15):
                tile(-5.8 + k * 0.284, 1.956, a, 0.045, 0.089, 0.018, metal)
        tile(-3.822, 1.939, a, 4.16, 0.026, 0.021, dark)
    for x, w, r, m in [
        (-5.88, 0.11, 1.963, metal),
        (-5.77, 0.018, 1.943, silver),
        (-1.96, 0.14, 1.962, ash),
        (-1.9, 0.05, 1.984, silver),
        (-1.77, 0.14, 1.956, metal),
        (-1.72, 0.05, 1.975, bright),
    ]:
        cyl(x - w / 2, x + w / 2, r, m)
    for i in range(40):
        a = tau * i / 40
        tile(-1.843, 1.975, a, 0.032, 0.069, 0.018, black)
        if i % 3 == 0:
            rib(-1.82, 1.988, a, 0.014, 0.026, bright)
    # Radiator strips alternate between wide smooth and corrugated panels.
    for a in [0.754, pi + 0.754]:
        wrap(-5.51, -4.21, 1.95, a, a + 1.86, ivory, n=65)
        for i in range(37):
            t = a + 0.05 * i
            wrap(-5.45, -4.26, 1.96, t, t + 0.012, plate, n=2)
        for x in (-5.684, -5.59, -4.146, -4.075):
            wrap(x, x + 0.045, 1.971, a, a + 1.89, silver, n=61)
    for a in [1.01, 4.36, 5.48]:
        wrap(-3.91, -2.16, 1.954, a - 0.22, a + 0.22, panel)
        for i in range(18):
            wrap(-3.84 + i * 0.09, -3.81 + i * 0.09, 1.96, a - 0.196, a + 0.196, ivory)
    for a in [-0.44, 1.131, 2.7, 4.27]:
        quad(-2.868, 1.985, a)
        for j in range(6):
            tile(-3.8 + j * 0.26, 1.99, a - 0.18, 0.16, 0.12, 0.07, rand.choice(mm))
        for j in range(2):
            rib(-3.57, 1.951, a + 0.15, 0.048, 0.077, metal, 8)
            rib(-3.57, 1.999, a + 0.15, 0.009, 0.054, dark, 8)
    for i in range(90):
        a = rand.uniform(0.781, 5.855)
        x = rand.uniform(-5.71, -2.015)
        tile(
            x,
            1.972,
            a,
            rand.uniform(0.019, 0.065),
            rand.uniform(0.019, 0.089),
            0.008,
            rand.choice([plate, ash, silver]),
        )
    for a in [-0.346, 0.72]:
        for j in range(9):
            rib(-5.576 + j * 0.413, 1.948, a, 0.019, 0.016, bright, n=7)
    # S-band mast and four parabolic reflectors.
    a = -1.77
    end = pos(-6.58, 3.54, a)
    for q in (-0.11, 0, 0.11):
        tube(pos(-5.935, 1.77, a + q), end, 0.039, silver)
    for k in (-1, 1):
        for j in (-1, 1):
            c = end + X * (0.416 * k) + rad(a + 0.5 * pi) * (0.416 * j)
            tube(c, end, 0.033, ash)
            u = rad(a + 0.27)
            tube(c, c + u * 0.19, 0.093, ash, 0.398, n=32, cap=False)
            tube(c + u * 0.181, c + u * 0.199, 0.408, bright, n=32, cap=False)
            tube(c + u * 0.145, c + u * 0.166, 0.34, graphite, n=32)
            tube(c, c + u * 0.318, 0.019, bright)


def command():
    # The command module is a conical frustum. Detail sits on its surface.
    cyl(-1.705, -1.62, 1.919, dark)
    cyl(-1.624, -1.55, 1.934, black, 1.943)
    cyl(-1.55, -1.5, 1.952, bright, 1.941)

    def r(x):
        return 1.94 - 0.476 * (x + 1.5)

    cyl(-1.5, 1.40, 1.938, metal, r(1.40))
    for k in range(32):
        a = k * tau / 32
        wrap(
            -1.49,
            1.38,
            1.94,
            a,
            a + tau / 32 - 0.001,
            rand.choice([metal, metal, metal, steel, metal, silver]),
            r(1.38) + 0.003,
        )
        for x in (-1.47, -1.315, 0.17, 1.204):
            wrap(x, x + 0.016, r(x) + 0.011, a, a + tau / 32 - 0.012, dark, r(x + 0.016) + 0.013)
            rib(x, r(x) + 0.018, a + 0.012, 0.018, 0.022, bright, n=7)
        if k % 4 == 0:
            wrap(-1.34, -1.12, r(-1.34) + 0.009, a - 0.057, a + 0.055, black, r(-1.12) + 0.009, n=8)
            rib(-1.24, r(-1.24) + 0.041, a, 0.01, 0.067, night)

    # Crew hatch and windows.
    def patch(x, y, a, t, w, l, d, m):
        u = (X - rad(a) * 0.476).normalized()
        v = rad(a + pi / 2)
        box(pos(x, r(x), a) + v * y + t * u + u.cross(v) * w, u * l[0], v * l[1], u.cross(v) * d, m)

    for k in range(3):
        patch(
            -0.567,
            0,
            0.49,
            0,
            k * 0.009,
            [(1.02, 1.026), (0.989, 0.988), (0.951, 0.941)][k],
            0.014,
            [bright, black, metal][k],
        )
    for y in [-0.48, 0.48]:
        for t in [-0.43, -0.21, 0.04, 0.28, 0.44]:
            patch(-0.567, y, 0.49, t, 0.025, (0.052, 0.032), 0.016, graphite)
    for k, a in enumerate((-0.43, 0.49, 1.41, 0.03, 1.00)):
        x = -0.515 if k < 3 else 0.655
        w = 0.43 if k < 3 else 0.239
        h = w * 1.14
        for i, m in enumerate([silver, dark, steel, night, glass]):
            patch(
                x,
                0,
                a,
                0.062 if k == 1 else 0,
                0.064 + i * 0.014,
                (h - i * 0.045, w - i * 0.036),
                0.02,
                m,
            )
    cyl(1.369, 1.453, 0.581, black)
    for x, w, radius, m in [
        (1.409, 0.049, 0.603, steel),
        (1.48, 0.094, 0.515, graphite),
        (1.559, 0.112, 0.498, ash),
        (1.612, 0.083, 0.614, bright),
        (1.68, 0.125, 0.506, black),
    ]:
        cyl(x, x + w, radius, m)
    for k in range(16):
        tile(1.58, 0.587, tau * k / 16, 0.23, 0.041, 0.046, steel)
    for k in range(36):
        a = k * tau / 36
        if k % 4 == 0:
            tile(-1.203, 1.835, a, 0.087, 0.134, 0.021, black)
        if k % 5:
            wrap(0.232, 0.722, 1.122, a, a + 0.003, ash, 0.886, n=3)
    for a in (2.49, -1.65):
        for i in range(5):
            patch(-1.047, -0.2 + i * 0.085, a, 0.25, 0.034, (0.64, 0.045), 0.065, ash)
    # Umbilical and separation mechanism.
    for a in [-1.12]:
        tile(-1.975, 1.974, a, 0.6, 0.364, 0.103, metal)
        box(
            pos(-1.45, 1.921, a),
            X * 1.06 - rad(a) * 0.237,
            rad(a - pi / 2) * 0.34,
            rad(a) * 0.152,
            silver,
        )
        tile(-1.701, 2.079, a, 0.095, 0.406, 0.091, panel)


def lunar():
    # Docking tunnel and angular pressure cabin.
    cyl(1.80, 2.208, 0.615, graphite)
    cyl(1.855, 1.96, 0.68, ash)
    cyl(2.07, 2.79, 1.07, crinkle, 1.54, n=8, flat=True)
    cyl(2.71, 4.76, 1.616, [dark, black, ash, dark, ash, graphite], 1.636, n=8, flat=True)
    cyl(4.44, 4.92, 1.52, foil, 1.74, n=8, flat=True)
    for a in (0.06, pi + 0.06):
        tile(3.683, 1.4, a, 1.85, 0.94, 0.675, graphite)
        tile(3.617, 1.737, a, 1.86, 0.98, 0.061, plate)
        for m, r, l in [
            (plate, 1.768, 0.261),
            (dark, 1.809, 0.236),
            (bright, 1.825, 0.224),
            (glass, 1.834, 0.197),
        ]:
            rib(3.293, r, a, 0.041, l, m, 24)
        for j in range(7):
            tile(2.855 + j * 0.22, 1.784, a + 0.216, 0.045, 0.02, 0.018, black)
            tile(2.855 + j * 0.22, 1.784, a - 0.216, 0.045, 0.02, 0.018, black)
        for side in (-1, 1):
            t = a + 0.54 * side
            mid = rad(a) * 1.78
            corner = rad(t) * 1.895
            p = X * 2.694 + mid + rad(a + side * pi / 2) * 0.49
            q = X * 4.535 + mid + rad(a + side * pi / 2) * 0.49
            s = X * 3.165 + corner
            m = X * 3.96 + rad(a + side * 0.716) * 1.88
            f = X * 4.541 + rad(a + side * 0.817) * 1.869
            sheet(black, p, s, m, q)
            sheet(panel, s, m, f)
            sheet(metal, f, q, m)
            sheet(ash, q, f, rad(a + 0.31 * side) * 1.677 + X * 4.875)
            sheet(dark, p, s, X * 2.301 + rad(a + side * 0.55) * 1.50)
            sheet(
                graphite,
                s,
                X * 2.301 + rad(a + side * 0.55) * 1.5,
                rad(a + 0.95 * side) * 1.72 + X * 3.035,
            )
            sheet(ash, p, X * 2.343 + rad(a) * 1.201, rad(a) * 1.781 + X * 2.688)
            for u, v in [(s, m), (m, q), (m, f), (p, q)]:
                tube(u, v, 0.014, steel, n=5)
            if side == 1:
                b = rad(a + side * 0.57) * 1.512 + X * 2.22
                d = rad(a + side * 0.95) * 1.735 + X * 2.84
                sheet(night, p, s, b)
                sheet(black, s, b, d)
                tube(p, b, 0.038, silver)
                tube(s, b, 0.021, ash)
                tube(s, d, 0.036, silver)
            else:
                tube(p, s, 0.027, silver)
                sheet(panel, p, s, X * 2.47 + rad(a - 0.71) * 1.441)
    for a in (-1.41, 1.43):
        tile(3.818, 1.456, a, 1.408, 1.854, 0.691, graphite)
        tile(3.818, 1.813, a, 1.408, 1.856, 0.021, crinkle)
        for j in [-1, 0, 1]:
            tile(4.469, 1.78, a + j * 0.34, 0.178, 0.182, 0.241, ash)
    for a in [0.802, 2.303, 4.044, 5.416]:
        quad(4.273, 1.944, a)
        for j in (-1, 1):
            tube(pos(4.267, 1.944, a), pos(4.74, 1.701, a + j * 0.21), 0.029, bright)
        tube(pos(4.19, 1.932, a), pos(3.781, 1.824, a + 0.05), 0.038, black)
    # Wrinkled insulating blanket over the octagonal descent stage.
    cyl(4.88, 7.043, 2.113, crinkle, n=8, flat=True)
    for i in range(8):
        a = pi * 0.25 * i
        points = []
        for j in range(13):
            x = 4.893 + j * 0.176
            for k in range(12):
                p = pos(x, 2.14, a).lerp(pos(x, 2.14, a + pi / 4), k / 11)
                points.append(p + V([rand.uniform(-0.041, 0.041) for _ in range(3)]))
        shape(
            points,
            [
                (j * 12 + k, j * 12 + k + 1, (j + 1) * 12 + k + 1, (j + 1) * 12 + k)
                for j in range(12)
                for k in range(11)
            ],
            foil if i % 3 else crinkle,
        )
        tube(pos(4.85, 2.152, a), pos(7.044, 2.152, a), 0.022, silver)
        for x in (4.856, 5.04, 6.78, 7.014):
            tube(pos(x, 2.18, a), pos(x, 2.18, a + pi / 4), 0.024, metal if x > 5.1 else bright)
        if i % 2:
            tile(6.205, 1.988, a + 0.39, 1.244, 1.068, 0.054, crinkle)
    cyl(7.04, 7.47, 0.36, black, 0.79, n=50)
    # Four folded landing legs with footpads and truss supports.
    for i in range(4):
        a = i * pi / 2 + 0.403
        p = pos(5.34, 2.831, a)
        knee = pos(6.82, 2.686, a)
        foot = pos(7.562, 2.47, a)
        for angle in (-0.337, 0.337):
            tube(p, pos(4.873, 2.139, a + angle), 0.033, bright)
            tube(knee, pos(5.953, 2.019, a + angle), 0.047, panel)
            tube(foot, pos(6.995, 2.12, a + angle), 0.037, silver)
            tube(p.lerp(knee, 0.76), pos(6.243, 2.052, a + angle), 0.027, bright)
        tube(p, knee, 0.105, foil)
        tube(p.lerp(knee, 0.47), knee, 0.071, silver)
        tube(knee, foot, 0.079, metal)
        tube(foot, foot + X * 0.079, 0.421, foil, 0.463, 40)
        tube(foot + X * 0.046, foot + X * 0.075, 0.498, bright, n=42)
        tube(p, pos(5.401, 1.966, a), 0.048, ash)
        if not i:
            for d in (-1, 1):
                gap = rad(a + 0.5 * pi) * 0.243 * d
                tube(p + gap, foot + gap, 0.018, steel)
            for j in range(9):
                gap = rad(a + 0.5 * pi) * 0.254
                t = p.lerp(foot, (j + 0.44) / 9)
                tube(t - gap, t + gap, 0.014, bright, n=8)
    # Tracking antenna on the ascent stage.
    v = pos(3.192, 2.585, 1.493)
    for d in (-1, 1):
        tube(v, pos(3.045 + 0.446 * d, 1.767, 1.477 + 0.166 * d), 0.026, silver)
    a = V((-0.46, -0.4, 0.74)).normalized()
    tube(v, v + a * 0.181, 0.076, ash, 0.36, n=42)
    tube(v + a * 0.186, v + a * 0.19, 0.39, bright, n=42)
    tube(v + a * 0.192, v + a * 0.196, 0.349, metal, n=42)
    tube(v, v + a * 0.389, 0.024, silver)
    tube(pos(3.08, 1.899, 1.1), pos(2.767, 2.732, 1.102), 0.022, ash)
    tube(pos(2.768, 2.732, 1.102), pos(2.756, 2.792, 1.102), 0.098, steel)


def sunlight(location, power, angle=0.038):
    data = bpy.data.lights.new("Sun", "SUN")
    data.energy = power
    data.angle = angle
    obj = bpy.data.objects.new("Sun", data)
    obj.location = location
    obj.rotation_euler = (-V(location)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(obj)
    return obj


cam = bpy.data.objects.new("Tracking", bpy.data.cameras.new("85 mm"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.rotation_mode = "QUATERNION"


def look(position, target, angle=0, focal=64):
    cam.location = position
    cam.rotation_quaternion = (target - position).to_track_quat("-Z", "Y") @ Quaternion(Z, angle)
    cam.data.lens = focal


def project(p):
    from bpy_extras.object_utils import world_to_camera_view

    v = world_to_camera_view(sc, cam, p)
    return [v.x, 1 - v.y, v.z]


def orbit(f):
    t = f / 249
    # Dolly past the motor towards the open bay.
    a = -0.88 + 1.092 * t
    r = 35.1 + 1.4 * t
    target = V((-0.76 + 1.02 * t, 0, -0.02))
    loc = V((sin(a) * r, -cos(a) * r, 5.45 - 7.5 * t))
    look(loc, target, -0.153 - 0.197 * t, 62)
    bpy.context.view_layer.update()
    return {
        key: project(p)
        for key, p in {
            "bay": pos(-4.046, 1.966, 0.18),
            "nose": pos(1.56, 0, 0),
            "dish": pos(-6.58, 3.54, -1.77),
            "service": pos(-5.41, 1.06, 0),
            "lm": pos(4.0, 1.2, 0),
            "tip": pos(7.68, 0, 0),
            "jet": pos(-4.47, 6.6, -0.24),
            "engine": pos(-8.59, 0, 0),
            "aft": pos(-5.046, 1.966, 0.18),
            "rim": pos(-4.046, 2.966, 0.18),
            "low": pos(-4.046, 1.966, 0.18) - Z,
        }.items()
    }


def canopy_material(name, tone, glow):
    """Sun shines through the nylon as the capsule descends."""
    index = material(name, tone, 0.02, 0.82)
    tree = materials[index].node_tree
    bs = tree.nodes["Principled BSDF"]
    light = tree.nodes.new("ShaderNodeBsdfTranslucent")
    light.inputs["Color"].default_value = color(min(1.0, tone * 1.15))
    mix = tree.nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = glow
    tree.links.new(bs.outputs[0], mix.inputs[1])
    tree.links.new(light.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], tree.nodes["Material Output"].inputs[0])
    return index


skirt = []


def canopy(index, bright_fabric, shaded_fabric, tape, thread):
    """A vent, scalloped ring sails and 72 suspension lines per parachute."""
    gores = 72
    segments = gores * 5
    tension = [rand.uniform(0.82, 1.07) for _ in range(gores)]
    phase = tau * (index * 0.193 + 0.044)

    def cloth(angle, distance):
        fraction = distance / 11
        a = angle / segments * tau + phase
        arc = 0.064 + fraction * 1.522
        # The fabric between each pair of tapes bows outward under load.
        p = (angle % 5) / 5
        rounding = sin(pi * p) * tension[(angle // 5) % gores]
        kink = (
            0.12 * sin(a * 2.0) * sin(arc)
            + 0.034 * sin(a * 10)
            + 0.016 * cos(a * 13 + fraction * 3)
        )
        r = (9.13 + 0.24 * rounding + kink) * sin(arc)
        h = (
            31.32
            + (7.42 + 0.17 * rounding) * cos(arc)
            + 0.14 * sin(a * 4.0) * fraction**2
            - 0.28 * rounding * fraction**4
        )
        return V((r * cos(a), r * sin(a), h))

    # Thin bands under tension separate the sails.
    def ring(d):
        return [cloth(i, d) for i in range(segments)]

    row = ring(0)
    for j in range(11):
        lower = ring(j + 0.97)
        bands = [bright_fabric if (k // 30 + index) % 2 else shaded_fabric for k in range(segments)]
        sleeve(lower, row, bands, True)
        row = ring(j + 1)
        sleeve(row, lower, tape, True)
    sleeve(ring(0.1), ring(0), tape, True)
    for k in range(gores):
        i = k * 5
        # Reserve the exact moving endpoints of the suspension lines.
        if k == 0:
            skirt.append([])
        skirt[index].append(cloth(i, 11))
        if k % 6 == 0:
            for j in range(11):
                tube(cloth(i, j), cloth(i, j + 1), 0.012, thread, n=4)
    tube(V((0, 0, 0)), Z * 2.73, 0.055, thread, 0.075, n=8)
    tube(Z * 2.69, Z * 2.88, 0.087, silver, 0.063, n=8)
    return bake(f"Main {index + 1}")


def recovery(f):
    time = f / 30
    # In a camera that tracks the ship, the capsule keeps descending.
    # Light rotations around the riser keep the load suspended by the lines.
    for i, chute in enumerate(chutes):
        theta = -pi / 2 + tau * i / 3 - 0.10 + 0.046 * time + 0.021 * sin(time * 1.6 + i * 2.8)
        rake = 0.362 + 0.0105 * sin(time * 1.23 + i * 1.78) + 0.018 * cos(time * 0.68 - i * 1.2)
        lean = Quaternion(V((-sin(theta), cos(theta), 0)), rake)
        inflation = 1 + 0.008 * sin(time * 3.1 + i * 3.11)
        chute.rotation_mode = "QUATERNION"
        chute.rotation_quaternion = lean @ Quaternion(Z, 0.02 * sin(time * 1.62 + i) + i * 0.26)
        chute.scale = V((inflation, inflation, 1.0 - (inflation - 1) * 0.27))

    ship.rotation_mode = "QUATERNION"
    ship.rotation_quaternion = Quaternion(Z, -0.41 + 0.12 * time) @ Quaternion(
        Y, -pi / 2 + 0.31 + sin(1.33 * time) * 0.049
    )
    ship.location = -(ship.rotation_quaternion @ V((1.83, -0.42, 0.22)))
    # Tilt down as the command module descends past the line of sight.
    look(V((-1.0 + time * 0.42, -239 + 1.6 * time, -31.0 + 8.84 * time)), V((0, 0, 17.65)), 0, 119)
    bpy.context.view_layer.update()
    # Project the sub-pixel cords into the 2D compositor for clean edges in motion.
    lines = []
    for i, chute in enumerate(chutes):
        transform = chute.matrix_world
        lines.append([project(transform @ (Z * 2.69)), *[project(transform @ p) for p in skirt[i]]])
    return {
        "shield": project(ship.location - ship.rotation_quaternion @ (X * 1.70)),
        "risers": project(V((0, 0, 0))),
        "lines": lines,
    }


if sequence == "orbit":
    service()
    command()
    lunar()
    model = bake("Apollo 13")
    print("Stack", len(model.data.polygons), "faces")
    sunlight((-6, 3, 7), 7, 0.029)
    sunlight((3, 4, 1.6), 2.72, 0.09)
    sunlight((-1, -6, -2), 0.23, 0.28)
    sunlight((3, -1, 4.0), 2.3, 0.24)
    animate = orbit
elif sequence == "recovery":
    sc.cycles.filter_width = 1.47
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = color(0.115)
    sc.cycles.max_bounces = 1
    command()
    ship = bake("Odyssey")
    sunlight((5, 8.2, 2.1), 5.41, 0.07)
    sunlight((-6, 1, 2.4), 0.58, 0.28)
    white_fabric = canopy_material("white nylon", 0.86, 0.55)
    dark_fabric = canopy_material("striped nylon", 0.094, 0.36)
    seam = canopy_material("tape", 0.14, 0.31)
    thread = material("shrouds", 0.075, 0.05, 0.93)
    chutes = [canopy(i, white_fabric, dark_fabric, seam, thread) for i in range(3)]
    animate = recovery
else:
    raise ValueError(sequence)

for f in range(frame0, frame1 + 1):
    record = animate(f)
    base = out / f"{f:04d}"
    base.with_suffix(".json").write_text(json.dumps(record))
    sc.render.filepath = str(base.absolute()) + ".png"
    bpy.ops.render.render(write_still=True)
