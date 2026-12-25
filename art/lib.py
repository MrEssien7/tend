"""Procedural houseplants for Tend. Everything here is generated: no photos, no bought models."""
import bpy, math, random
import numpy as np
from mathutils import Vector, Matrix

TAU = math.tau


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    w = bpy.data.worlds.new("w")
    s.world = w
    return s


# ---------- small maths ----------
def pchip(xs, ys, x):
    """Monotone cubic interpolation, so leaf outlines never overshoot."""
    xs, ys, x = np.asarray(xs, float), np.asarray(ys, float), np.asarray(x, float)
    h = np.diff(xs)
    d = np.diff(ys) / h
    m = np.zeros_like(ys)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    t = (x - xs[i]) / h[i]
    return (
        (2 * t**3 - 3 * t**2 + 1) * ys[i]
        + (t**3 - 2 * t**2 + t) * h[i] * m[i]
        + (-2 * t**3 + 3 * t**2) * ys[i + 1]
        + (t**3 - t**2) * h[i] * m[i + 1]
    )


def value_noise(w, h, fx, fy, rng, octaves=4, gain=0.5):
    out = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        gx, gy = max(2, int(fx * 2**o)) + 1, max(2, int(fy * 2**o)) + 1
        g = rng.random((gy, gx))
        X, Y = np.linspace(0, gx - 1.001, w), np.linspace(0, gy - 1.001, h)
        xi, yi = X.astype(int), Y.astype(int)
        xf, yf = X - xi, Y - yi
        xf, yf = xf * xf * (3 - 2 * xf), (yf * yf * (3 - 2 * yf))[:, None]
        a = g[yi][:, xi] * (1 - xf) + g[yi][:, xi + 1] * xf
        b = g[yi + 1][:, xi] * (1 - xf) + g[yi + 1][:, xi + 1] * xf
        out += amp * (a * (1 - yf) + b * yf)
        tot += amp
        amp *= gain
    return out / tot


def image(name, rgb, data=False):
    """rgb: h,w,3 in 0..1 display values, first row = v 0."""
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(name, w, h, float_buffer=data)
    if data:
        im.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = rgb if rgb.ndim == 3 else rgb[..., None]
    im.pixels.foreach_set(px.ravel())
    im.pack()
    return im


def hexrgb(s):
    s = s.lstrip("#")
    return np.array([int(s[i : i + 2], 16) / 255 for i in (0, 2, 4)])


def lin(c):
    c = np.asarray(hexrgb(c) if isinstance(c, str) else c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + b * t


# ---------- materials ----------
def principled(name, color=None, rough=0.5, coat=0.0, spec=0.5, sss=0.0, sss_color=None, metallic=0.0, transmission=0.0, ior=1.45, coat_rough=0.1, sheen=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    if color is not None:
        b.inputs["Base Color"].default_value = (*lin(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = coat_rough
    b.inputs["Specular IOR Level"].default_value = spec
    b.inputs["Metallic"].default_value = metallic
    b.inputs["IOR"].default_value = ior
    b.inputs["Transmission Weight"].default_value = transmission
    b.inputs["Sheen Weight"].default_value = sheen
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss
        b.inputs["Subsurface Radius"].default_value = sss_color or (0.6, 0.8, 0.3)
        b.inputs["Subsurface Scale"].default_value = 0.02
    return m, nt, b


def leaf_material(name, tex, bump=None, rough=0.38, coat=0.25, through=0.28, through_tint=(1.15, 1.25, 0.6), bump_strength=0.25, under=None):
    """Glossy skin on top, light glowing through from behind: that is what makes a leaf read as alive."""
    m, nt, b = principled(name, rough=rough, coat=coat, coat_rough=0.18)
    L, N = nt.links, nt.nodes
    ti = N.new("ShaderNodeTexImage")
    ti.image = tex
    ti.extension = "EXTEND"
    col = ti.outputs["Color"]
    # each leaf is a slightly different green
    oi = N.new("ShaderNodeObjectInfo")
    hsv = N.new("ShaderNodeHueSaturation")
    mr = N.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.82, 1.14
    L.new(oi.outputs["Random"], mr.inputs["Value"])
    L.new(mr.outputs[0], hsv.inputs["Value"])
    mr2 = N.new("ShaderNodeMapRange")
    mr2.inputs["To Min"].default_value, mr2.inputs["To Max"].default_value = 0.49, 0.507
    L.new(oi.outputs["Random"], mr2.inputs["Value"])
    L.new(mr2.outputs[0], hsv.inputs["Hue"])
    L.new(col, hsv.inputs["Color"])
    col = hsv.outputs["Color"]
    if under is not None:
        geo = N.new("ShaderNodeNewGeometry")
        mx = N.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        L.new(geo.outputs["Backfacing"], mx.inputs["Factor"])
        L.new(col, mx.inputs[6])
        mx.inputs[7].default_value = (*lin(under), 1)
        col = mx.outputs[2]
    L.new(col, b.inputs["Base Color"])
    if bump is not None:
        bi = N.new("ShaderNodeTexImage")
        bi.image = bump
        bi.extension = "EXTEND"
        bn = N.new("ShaderNodeBump")
        bn.inputs["Strength"].default_value = bump_strength
        bn.inputs["Distance"].default_value = 0.01
        L.new(bi.outputs["Color"], bn.inputs["Height"])
        L.new(bn.outputs["Normal"], b.inputs["Normal"])
    tr = N.new("ShaderNodeBsdfTranslucent")
    tint = N.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs["Factor"].default_value = 1
    L.new(col, tint.inputs[6])
    tint.inputs[7].default_value = (*through_tint, 1)
    L.new(tint.outputs[2], tr.inputs["Color"])
    ms = N.new("ShaderNodeMixShader")
    ms.inputs[0].default_value = through
    out = next(n for n in N if n.type == "OUTPUT_MATERIAL")
    L.new(b.outputs[0], ms.inputs[1])
    L.new(tr.outputs[0], ms.inputs[2])
    L.new(ms.outputs[0], out.inputs["Surface"])
    return m


def noisy(nt, b, a, c, scale=8.0, detail=6, lo=0.35, hi=0.65, bump=0.0, bump_scale=60.0, coords="Object"):
    """Two colours mixed by noise, with an optional fine bump."""
    N, L = nt.nodes, nt.links
    tc = N.new("ShaderNodeTexCoord")
    nz = N.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = detail
    L.new(tc.outputs[coords], nz.inputs["Vector"])
    r = N.new("ShaderNodeValToRGB")
    r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = lo, hi
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (*lin(a), 1), (*lin(c), 1)
    L.new(nz.outputs[0], r.inputs[0])
    L.new(r.outputs[0], b.inputs["Base Color"])
    if bump:
        n2 = N.new("ShaderNodeTexNoise")
        n2.inputs["Scale"].default_value = bump_scale
        n2.inputs["Detail"].default_value = 8
        L.new(tc.outputs[coords], n2.inputs["Vector"])
        bn = N.new("ShaderNodeBump")
        bn.inputs["Strength"].default_value = bump
        bn.inputs["Distance"].default_value = 0.01
        L.new(n2.outputs[0], bn.inputs["Height"])
        L.new(bn.outputs[0], b.inputs["Normal"])


# ---------- geometry ----------
def add_mesh(name, V, F, uv=None, mat=None, matrix=None, smooth=True, solid=0.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(map(int, f)) for f in F])
    if uv is not None:
        lay = me.uv_layers.new(name="UVMap")
        idx = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", idx)
        lay.data.foreach_set("uv", np.asarray(uv, np.float32)[idx].ravel())
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    if matrix is not None:
        o.matrix_world = matrix
    if solid:
        md = o.modifiers.new("s", "SOLIDIFY")
        md.thickness = solid
        md.offset = 0
    return o


def frame(origin, forward, up):
    """Matrix whose +Y is forward and +Z is as near `up` as possible."""
    y = Vector(forward).normalized()
    z = Vector(up)
    z = (z - y * z.dot(y))
    if z.length < 1e-5:
        z = Vector((0, 0, 1)).cross(y).cross(y) * -1
    z.normalize()
    x = y.cross(z)
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = Vector(origin)
    return M


CORDATE_S = [0, 0.03, 0.08, 0.14, 0.20, 0.30, 0.42, 0.55, 0.68, 0.80, 0.90, 0.96, 1.0]
CORDATE_OUT = [0.46, 0.70, 0.86, 0.95, 0.99, 1.0, 0.94, 0.82, 0.63, 0.41, 0.19, 0.07, 0.0]
CORDATE_IN = [0.44, 0.25, 0.15, 0.07, 0.0]


def heart_leaf(name, L, W, mat, matrix, lobe=0.25, fold=0.10, cup=0.0, droop=0.5, wave=0.0, seed=0, ny=44, nx=11, out=None, droop_pow=1.3, tip_curl=0.0, side=0.0):
    """Heart-shaped blade. Origin is where the stalk joins; +Y runs to the tip; +Z is the glossy side."""
    rng = random.Random(seed)
    ph1, ph2 = rng.uniform(0, TAU), rng.uniform(0, TAU)
    s = np.linspace(0, 1, ny) ** 1.0
    y = -lobe * L + s * (1 + lobe) * L
    s0 = lobe / (1 + lobe)
    xo = W * pchip(CORDATE_S, out or CORDATE_OUT, s)
    if lobe > 0.01:
        si = np.array([0, 0.15, 0.4, 0.7, 1.0]) * s0
        xi = np.minimum(np.where(s < s0, W * pchip(si, CORDATE_IN, np.minimum(s, s0)), 0), xo * 0.98)
    else:
        xi = np.zeros_like(s)
    th = np.where(y > 0, droop * (np.maximum(y, 0) / L) ** droop_pow + tip_curl * np.maximum(0, y / L - 0.75) * 4, droop * 0.15 * y / L)
    dy = np.gradient(y)
    cy, cz = np.cumsum(np.cos(th) * dy), -np.cumsum(np.sin(th) * dy)
    k = np.argmin(abs(y))
    cy, cz = cy - cy[k], cz - cz[k]
    cx = side * L * (np.maximum(y, 0) / L) ** 2
    V, UV, F = [], [], []
    for sgn in (-1, 1):
        base = len(V)
        for j in range(ny):
            for i in range(nx):
                t = i / (nx - 1)
                x = xi[j] + (xo[j] - xi[j]) * t
                xn = x / W
                h = fold * x + cup * x * x / W
                h += wave * W * (xn**2) * (math.sin(3.2 * TAU * s[j] + ph1 + (1 if sgn > 0 else 0)) * 0.6 + math.sin(5.7 * TAU * s[j] + ph2) * 0.4)
                n = (0, math.sin(th[j]), math.cos(th[j]))
                V.append((cx[j] + sgn * x, cy[j] + n[1] * h, cz[j] + n[2] * h))
                UV.append((0.5 + sgn * 0.5 * (x / max(W, 1e-6)), s[j]))
        for j in range(ny - 1):
            for i in range(nx - 1):
                a = base + j * nx + i
                q = (a, a + 1, a + nx + 1, a + nx)
                F.append(q if sgn > 0 else q[::-1])
    o = add_mesh(name, V, F, UV, mat, matrix)
    md = o.modifiers.new("w", "WELD")
    md.merge_threshold = L * 0.0008
    ss = o.modifiers.new("ss", "SUBSURF")
    ss.levels = ss.render_levels = 1
    return o


def strap_leaf(name, L, W, mat, origin, azim, elev, curl, seed=0, ny=40, nx=7, fold=0.25, twist=0.0, prof=None, wob=0.0, curl_pow=1.0):
    """A long narrow blade that leaves the crown at `elev` and bends over by `curl` radians along its length."""
    rng = random.Random(seed)
    prof = prof or ([0, 0.05, 0.25, 0.6, 0.85, 0.96, 1], [0.55, 0.75, 1.0, 0.9, 0.5, 0.18, 0.0])
    s = np.linspace(0, 1, ny)
    w = W * pchip(prof[0], prof[1], s)
    ds = L / (ny - 1)
    P = np.zeros((ny, 3))
    T, U = [], []
    p = np.array(origin, float)
    wph = rng.uniform(0, TAU)
    for j in range(ny):
        a = azim + wob * math.sin(s[j] * 2.6 + wph) * s[j]
        e = elev - curl * s[j] ** curl_pow
        t = np.array([math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)])
        P[j] = p
        p = p + t * ds
        side = np.array([-math.sin(a), math.cos(a), 0.0])
        nrm = np.cross(t, side) * -1
        tw = twist * s[j]
        sd = side * math.cos(tw) + nrm * math.sin(tw)
        T.append(sd)
        U.append(np.cross(sd, t) if False else np.cross(t, sd) * -1)
    V, UV, F = [], [], []
    for j in range(ny):
        up = U[j]
        if up[2] < 0 and abs(twist) < 0.01:
            up = -up
        for i in range(nx):
            v = -1 + 2 * i / (nx - 1)
            V.append(P[j] + T[j] * v * w[j] + up * abs(v) * w[j] * fold)
            UV.append((0.5 + v * 0.5, s[j]))
    for j in range(ny - 1):
        for i in range(nx - 1):
            a = j * nx + i
            F.append((a, a + 1, a + nx + 1, a + nx))
    o = add_mesh(name, V, F, UV, mat)
    ss = o.modifiers.new("ss", "SUBSURF")
    ss.levels = ss.render_levels = 1
    return o, P


def tube(name, pts, radii, mat, res=8):
    """A smooth stalk through the points, with its own radius at each."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 4
    cu.resolution_u = res
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for p, q, r in zip(sp.points, pts, radii if hasattr(radii, "__len__") else [radii] * len(pts)):
        p.co = (*q, 1)
        p.radius = r
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(pts))
    o = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(o)
    cu.materials.append(mat)
    return o


def bez(a, b, c, d, n=14):
    a, b, c, d = map(lambda v: np.array(v, float), (a, b, c, d))
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t**2 * c + t**3 * d


def lathe(name, prof, mat, seg=96, matrix=None, close=False):
    """Spin a profile of (radius, height) points round the vertical."""
    prof = np.asarray(prof, float)
    n = len(prof)
    V, F = [], []
    for k in range(seg):
        a = TAU * k / seg
        for r, z in prof:
            V.append((r * math.cos(a), r * math.sin(a), z))
    for k in range(seg):
        for i in range(n - 1):
            a, b = k * n + i, ((k + 1) % seg) * n + i
            F.append((a, b, b + 1, a + 1))
    return add_mesh(name, V, F, None, mat, matrix)


def round_profile(pts, r=0.02, n=6):
    """Fillet the corners of a polyline profile."""
    pts = [np.array(p, float) for p in pts]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        p, a, b = pts[i], pts[i - 1] - pts[i], pts[i + 1] - pts[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        q = min(r, la * 0.45, lb * 0.45)
        A, B = p + a / la * q, p + b / lb * q
        for t in np.linspace(0, 1, n):
            out.append((1 - t) ** 2 * A + 2 * (1 - t) * t * p + t * t * B)
    out.append(pts[-1])
    return out


def pot(kind="terracotta", R=0.5, H=0.9, taper=0.74, color=None, color2=None, wall=0.045, rim=True, gloss=0.0):
    """Returns the height of the soil surface and the inner radius there."""
    r0 = R * taper
    if rim:
        rh = H * 0.24
        ri = R * 0.94
        p = [(0, 0), (r0, 0), (ri - (ri - r0) * rh / H, H - rh), (R, H - rh + 0.004), (R * 1.02, H), (R * 1.02 - wall, H), (R - wall * 1.6, H - rh), (r0 * 0.9, 0.06), (0, 0.06)]
    else:
        p = [(0, 0), (r0, 0), (R, H), (R - wall, H), (r0 - wall, 0.06), (0, 0.06)]
    if kind == "terracotta":
        m, nt, b = principled("pot", rough=0.86, spec=0.3)
        noisy(nt, b, color or "#b9623f", color2 or "#c97a55", scale=3.2, bump=0.12, bump_scale=70)
    elif kind == "glaze":
        m, nt, b = principled("pot", color or "#e9e6df", rough=0.34, coat=0.5, coat_rough=0.12)
        noisy(nt, b, color or "#e9e6df", color2 or color or "#efece6", scale=2.5, bump=0.03, bump_scale=30)
    else:
        m, nt, b = principled("pot", rough=0.78, spec=0.35)
        noisy(nt, b, color or "#c9c4ba", color2 or "#d9d5cc", scale=4, bump=0.10, bump_scale=90)
    lathe("pot", round_profile(p, 0.022), m)
    hs = H - 0.085
    rs = R - wall * 1.15
    soil(rs, hs)
    return hs, rs


def soil(R, z, seed=3, dry=False, seg=80, rings=26):
    rng = np.random.default_rng(seed)
    n = value_noise(256, 256, 14, 14, rng, 5, 0.6)
    V, F = [(0, 0, z)], []
    for i in range(1, rings + 1):
        r = R * i / rings
        for k in range(seg):
            a = TAU * k / seg
            x, y = r * math.cos(a), r * math.sin(a)
            u, v = int((x / R * 0.5 + 0.5) * 254), int((y / R * 0.5 + 0.5) * 254)
            V.append((x, y, z + (n[v, u] - 0.5) * 0.075 * (R / 0.45) + 0.02 * (1 - (r / R) ** 2)))
    for k in range(seg):
        F.append((0, 1 + k, 1 + (k + 1) % seg))
    for i in range(rings - 1):
        for k in range(seg):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            F.append((a, a + seg, b + seg, b))
    m, nt, b = principled("soil", rough=0.95, spec=0.2)
    noisy(nt, b, "#2a1c13" if not dry else "#5b4431", "#4a3423" if not dry else "#8b6f54", scale=30, detail=8, bump=0.5, bump_scale=120)
    add_mesh("soil", V, F, None, m)
    # crumbs
    r2 = random.Random(seed)
    bm = []
    for i in range(170):
        a, r = r2.uniform(0, TAU), R * math.sqrt(r2.random()) * 0.96
        bpy_ico(f"c{i}", (r * math.cos(a), r * math.sin(a), z + 0.018 + r2.uniform(-0.012, 0.018)), r2.uniform(0.007, 0.02) * (R / 0.45), m, r2)


_ico = {}


def bpy_ico(name, loc, r, mat, rng, scale=None):
    key = mat.name
    if key not in _ico or _ico[key].name not in bpy.data.meshes:
        t = (1 + 5**0.5) / 2
        v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
        f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
        me = bpy.data.meshes.new("ico_" + key)
        me.from_pydata([tuple(np.array(q) / 1.902) for q in v], [], f)
        me.materials.append(mat)
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        _ico[key] = me
    o = bpy.data.objects.new(name, _ico[key])
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.scale = scale or tuple(r * rng.uniform(0.7, 1.3) for _ in range(3))
    o.rotation_euler = tuple(rng.uniform(0, TAU) for _ in range(3))
    return o


# ---------- leaf textures ----------
def grid(w=512, h=1024):
    u, v = np.meshgrid(np.linspace(-1, 1, w), np.linspace(0, 1, h))
    return u, v


def veins(u, v, n=8, slope=0.30, bend=0.10, sig=0.006, base=0.2, mid=0.022):
    a = abs(u)
    out = np.zeros_like(u)
    for i in range(n):
        y0 = base * 0.75 + (0.92 - base * 0.75) * (i / n) ** 0.95
        c = y0 + slope * a * (1 - 0.35 * i / n) + bend * a**2
        out = np.maximum(out, np.exp(-(((v - c) / sig) ** 2)) * np.clip(1.05 - a, 0, 1) ** 0.5 * 0.8)
    for k in (0.55, 1.1):  # veins into the lobes
        c = base - k * a * 0.35 - 0.02
        out = np.maximum(out, np.exp(-(((v - c) / sig) ** 2)) * np.clip(1 - a, 0, 1) * 0.6 * (v < base))
    return np.maximum(out, np.exp(-((u / mid) ** 2)) * (v > base * 0.95))


# ---------- light and camera ----------
def area(name, loc, target, size, power, color=(1, 1, 1), shape="SQUARE", size_y=None, spread=math.pi):
    l = bpy.data.lights.new(name, "AREA")
    l.energy, l.size, l.color, l.shape = power, size, color, shape if size_y is None else "RECTANGLE"
    if size_y:
        l.size_y = size_y
    l.spread = spread
    o = bpy.data.objects.new(name, l)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def world(color=(1, 1, 1), strength=0.35, top=None, bottom=None):
    w = bpy.context.scene.world
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    bg.inputs[1].default_value = strength
    if top is None:
        bg.inputs[0].default_value = (*color, 1)
        return
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sx = nt.nodes.new("ShaderNodeSeparateXYZ")
    r = nt.nodes.new("ShaderNodeValToRGB")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -1
    nt.links.new(tc.outputs["Generated"], sx.inputs[0])
    nt.links.new(sx.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs[0], r.inputs[0])
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (*bottom, 1), (*top, 1)
    nt.links.new(r.outputs[0], bg.inputs[0])


def camera(target, dist=9.0, elev=9.0, azim=0.0, lens=85, w=1000, h=1250, shift_y=0.0):
    c = bpy.data.cameras.new("cam")
    c.lens = lens
    c.shift_y = shift_y
    o = bpy.data.objects.new("cam", c)
    bpy.context.collection.objects.link(o)
    e, a = math.radians(elev), math.radians(azim)
    t = Vector(target)
    o.location = t + Vector((dist * math.cos(e) * math.sin(a), -dist * math.cos(e) * math.cos(a), dist * math.sin(e)))
    o.rotation_euler = (t - o.location).to_track_quat("-Z", "Y").to_euler()
    s = bpy.context.scene
    s.camera = o
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    return o


def studio(power=1.0, warm=1.0):
    """Late-morning window light from the upper left, a soft room for fill, a little rim behind."""
    world(strength=0.55, top=(0.95, 0.98, 1.0), bottom=(0.62, 0.60, 0.56))
    area("key", (-4.2, -3.6, 5.6), (0, 0, 1.2), 2.6, 520 * power, (1.0, 0.975 if warm else 1, 0.935 if warm else 1))
    area("fill", (4.6, -4.4, 2.2), (0, 0, 1.0), 4.0, 95 * power, (0.90, 0.96, 1.0))
    area("rim", (2.8, 4.2, 4.4), (0, 0, 1.4), 2.0, 260 * power, (1.0, 0.98, 0.93))


def catcher(z=0.0, size=30):
    me = bpy.data.meshes.new("floor")
    s = size / 2
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new("floor", me)
    bpy.context.collection.objects.link(o)
    o.is_shadow_catcher = True
    m, nt, b = principled("floor", "#d8d4cc", rough=0.9)
    me.materials.append(m)
    return o


def render(path, samples=64, transparent=True, view="Khronos PBR Neutral", look=None, exposure=0.0, gamma=1.0):
    s = bpy.context.scene
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.02
    s.cycles.use_denoising = True
    try:
        s.cycles.denoiser = "OPENIMAGEDENOISE"
    except TypeError as e:
        print("denoiser:", e)
    s.cycles.max_bounces = 8
    s.cycles.transparent_max_bounces = 12
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.film_transparent = transparent
    s.cycles.film_transparent_glass = True
    s.cycles.film_transparent_roughness = 0.1
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    s.render.image_settings.color_depth = "8"
    for v in (view, "Standard"):
        try:
            s.view_settings.view_transform = v
            break
        except TypeError as e:
            print("view:", e)
    if look:
        try:
            s.view_settings.look = look
        except TypeError as e:
            print("look:", e)
    s.view_settings.exposure, s.view_settings.gamma = exposure, gamma
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
