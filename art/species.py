"""The five plants likely at the booth, plus a cutting in a jar."""
from lib import *

GOLD = math.radians(137.508)


# ---------- anthurium 'White Champion' ----------
def anthurium_materials():
    rng = np.random.default_rng(5)
    u, v = grid(640, 1024)
    vn = veins(u, v, n=7, slope=0.34, bend=0.10, sig=0.0055, base=0.2, mid=0.017)
    n = value_noise(640, 1024, 5, 7, rng, 4)
    col = mix(hexrgb("#1f4a2c"), hexrgb("#3a7240"), np.clip(n * 1.1 - 0.1 + 0.18 * abs(u), 0, 1))
    col = mix(col, hexrgb("#86ab6a"), vn * 0.42)
    leaf = leaf_material("anth_leaf", image("al", col), image("alb", 0.5 - 0.42 * vn + 0.06 * n, True), rough=0.30, coat=0.55, through=0.20, bump_strength=0.55, under="#6f9660")
    n2 = value_noise(640, 1024, 4, 5, rng, 4)
    vn2 = veins(u, v, n=6, slope=0.40, bend=0.08, sig=0.010, base=0.2, mid=0.02)
    sp = mix(hexrgb("#fbfaf4"), hexrgb("#f3f3e6"), n2)
    sp = mix(sp, hexrgb("#dfe9c4"), np.clip((0.26 - v) * 2.6, 0, 1) * 0.55 + np.clip((v - 0.93) * 9, 0, 1) * 0.6)
    sp = mix(sp, hexrgb("#e9ecd6"), vn2 * 0.35)
    spathe = leaf_material("spathe", image("sp", sp), image("spb", 0.5 - 0.5 * vn2, True), rough=0.27, coat=0.6, through=0.26, through_tint=(1.0, 1.0, 0.92), bump_strength=0.5)
    sx, nt, b = principled("spadix", rough=0.6, sss=0.15, sss_color=(1.0, 0.7, 0.3))
    N, Lk = nt.nodes, nt.links
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ")
    r = N.new("ShaderNodeValToRGB")
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (*lin("#e6d58b"), 1), (*lin("#f6efcf"), 1)
    Lk.new(tc.outputs["Generated"], sep.inputs[0])
    Lk.new(sep.outputs["Z"], r.inputs[0])
    Lk.new(r.outputs[0], b.inputs["Base Color"])
    vo = N.new("ShaderNodeTexVoronoi")
    vo.inputs["Scale"].default_value = 46
    bn = N.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = 0.9
    bn.inputs["Distance"].default_value = 0.012
    bn.invert = True
    Lk.new(tc.outputs["Object"], vo.inputs["Vector"])
    Lk.new(vo.outputs["Distance"], bn.inputs["Height"])
    Lk.new(bn.outputs[0], b.inputs["Normal"])
    stem, nt2, b2 = principled("anth_stem", rough=0.45, coat=0.15)
    noisy(nt2, b2, "#4f7a3c", "#6d9450", scale=5)
    return leaf, spathe, sx, stem


def spadix(base, direction, L, r, mat):
    d = Vector(direction).normalized()
    prof = [(0, 0)] + [(r * (0.86 + 0.14 * math.sin(t * math.pi * 0.8)) * math.sqrt(max(0, 1 - max(0, (t - 0.86) / 0.14) ** 2)), t * L) for t in np.linspace(0, 1, 26)]
    q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    q.translation = Vector(base)
    return lathe("spadix", prof, mat, 28, q)


def anthurium(z, rs, leaves=13, flowers=4, scale=1.0, seed=11, yaw=0.0):
    leaf, spathe, sx, stem = anthurium_materials()
    R = random.Random(seed)
    # (azimuth, height, reach, size, how far it hangs): placed by hand for a good silhouette, then loosened a little
    base = [
        (-0.30, 1.06, 0.62, 1.00, 1.05), (-2.85, 0.98, 0.66, 1.02, 1.05), (0.42, 0.70, 0.84, 1.00, 1.15), (3.60, 0.66, 0.86, 0.98, 1.2),
        (-1.18, 0.52, 0.70, 0.96, 1.25), (1.45, 1.34, 0.34, 0.90, 0.65), (-2.10, 0.74, 0.58, 0.94, 1.15), (-0.72, 0.36, 0.92, 0.84, 1.3),
        (2.35, 1.16, 0.46, 0.92, 0.85), (-2.55, 0.34, 0.92, 0.84, 1.3), (0.95, 0.92, 0.66, 0.92, 1.0), (-1.62, 0.96, 0.36, 0.86, 1.0), (-1.75, 0.22, 0.80, 0.72, 1.35),
    ]
    for i, (a, h, reach, size, tilt) in enumerate(base[:leaves]):
        a, h, reach, size = a + yaw + R.uniform(-0.08, 0.08), h * scale * R.uniform(0.96, 1.04), reach * scale, size * scale
        out = np.array([math.cos(a), math.sin(a), 0])
        b0 = out * 0.05 + np.array([R.uniform(-0.03, 0.03), R.uniform(-0.03, 0.03), z - 0.02])
        tip = out * reach * 0.62 + np.array([0, 0, z + h])
        P = bez(b0, b0 + np.array([0, 0, h * 0.55]) + out * 0.02, tip - out * reach * 0.18 + np.array([0, 0, 0.05]), tip)
        tube(f"pet{i}", P, np.linspace(0.020, 0.012, len(P)) * scale**0.5, stem)
        # the blade hangs from the end of its stalk, tip outward and down, face turned to the room
        side = np.array([math.cos(a), 0.25 * math.sin(a), 0])
        fwd = side * 0.62 + np.array([0, -0.18, -math.sin(tilt * 0.62) * 0.95])
        up = np.array([-0.30, -0.78, 0.72]) + out * 0.28
        heart_leaf(f"leaf{i}", 0.66 * size, 0.315 * size, leaf, frame(tip, fwd, up), lobe=0.27, fold=0.13, droop=0.62, wave=0.05, seed=seed + i, side=R.uniform(-0.05, 0.05))
    fl = [(-1.95, 1.60, 0.30, 0.62, -0.32), (-0.55, 1.34, 0.62, 0.58, 0.42), (-2.80, 1.22, 0.70, 0.55, -0.50), (0.9, 1.78, 0.30, 0.46, 0.25)]
    for i, (a, h, reach, size, dx) in enumerate(fl[:flowers]):
        a += yaw
        h, reach, size = h * scale, reach * scale, size * scale
        out = np.array([math.cos(a), math.sin(a), 0])
        b0 = out * 0.03 + np.array([0, 0, z - 0.02])
        tip = out * reach + np.array([0, 0, z + h])
        P = bez(b0, b0 + np.array([0, 0, h * 0.6]), tip - out * reach * 0.35 - np.array([0, 0, h * 0.12]), tip, 18)
        tube(f"fst{i}", P, np.linspace(0.0145, 0.010, len(P)), stem)
        # an open heart, tilted to the light, tip away from the stalk
        M = frame(tip, (dx, -0.30, -0.62), (0.12 + dx * 0.2, -0.86, 0.62))
        heart_leaf(f"spathe{i}", 0.60 * size, 0.42 * size, spathe, M, lobe=0.24, fold=0.05, cup=0.42, droop=0.30, wave=0.035, seed=seed + 40 + i)
        n = np.array(M.col[2])[:3]
        f = np.array(M.col[1])[:3]
        spadix(tip + n * 0.012, f * 0.30 + n * 0.80 + np.array([0.0, 0, 0.42]), 0.36 * size, 0.034 * size**0.6, sx)


# ---------- golden pothos ----------
def pothos_material():
    rng = np.random.default_rng(9)
    ims = []
    for k in range(3):
        w, h = 512, 1024
        u, v = grid(w, h)
        a = abs(u)
        vn = veins(u, v, n=8, slope=0.30, bend=0.12, sig=0.005, base=0.2, mid=0.02)
        # streaks run out from the midrib, along the side veins
        N = value_noise(256, 1400, 3, 30, rng, 4, 0.5)
        M = value_noise(256, 1400, 3, 30, rng, 4, 0.5)
        yy = np.clip(((v - 0.30 * a - 0.12 * a * a) + 0.45) / 1.45, 0, 0.999)
        ix, iy = (a * 255).astype(int), (yy * 1399).astype(int)
        s = np.where(u < 0, N[iy, ix], M[iy, ix])
        big = value_noise(w, h, 2, 3, rng, 2)
        st = np.clip((s - 0.55 + (big - 0.5) * 0.40) * 5.5, 0, 1)
        n = value_noise(w, h, 5, 7, rng, 4)
        col = mix(hexrgb("#3f7d35"), hexrgb("#5c9c44"), n)
        col = mix(col, hexrgb("#dfe08a"), st * 0.85)
        col = mix(col, hexrgb("#a9c96f"), vn * 0.4)
        ims.append(leaf_material(f"poth{k}", image(f"po{k}", col), image(f"pob{k}", 0.5 - 0.4 * vn, True), rough=0.34, coat=0.4, through=0.30, bump_strength=0.4, under="#9dbd78"))
    return ims


def pothos_vine(P, mats, stem, seed, size=0.34, every=0.24, start=0.15, face=(-0.35, -1.0, 0.55), grow=1.0):
    """Leaves alternate along the stem, each on its own short stalk, turning toward the window."""
    R = random.Random(seed)
    P = np.array(P)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    tube(f"vine{seed}", P, np.linspace(0.016, 0.008, len(P)), stem)
    d, k = start, 0
    while d < cum[-1] + 0.001:
        p = np.array([np.interp(d, cum, P[:, c]) for c in range(3)])
        q = np.array([np.interp(min(d + 0.05, cum[-1]), cum, P[:, c]) for c in range(3)])
        t = q - p
        t /= np.linalg.norm(t) + 1e-9
        sd = np.cross(t, [0, -1, 0.3])
        sd /= np.linalg.norm(sd) + 1e-9
        sgn = 1 if k % 2 else -1
        f = 1 - 0.55 * (d / cum[-1]) ** 1.4 * grow
        s = size * f * R.uniform(0.88, 1.1)
        out = sd * sgn * 0.9 + np.array([0, -0.55, 0.25]) + t * 0.2
        out /= np.linalg.norm(out)
        jp = p + out * 0.17 * f + np.array([0, 0, 0.03])
        tube(f"pp{seed}_{k}", bez(p, p + t * 0.02 + out * 0.05, jp - out * 0.05 + np.array([0, 0, 0.03]), jp, 6), 0.0068, stem)
        fw = sd * sgn * R.uniform(0.35, 0.75) + np.array([0, -0.25, -0.75]) + t * 0.15
        up = np.array(face) + sd * sgn * 0.3 + np.array([R.uniform(-0.25, 0.25), 0, R.uniform(-0.15, 0.2)])
        heart_leaf(f"pl{seed}_{k}", s, s * 0.44, mats[(k + seed) % 3], frame(jp, fw, up), lobe=0.17, fold=0.14, droop=0.5, wave=0.05, seed=seed * 31 + k, side=R.uniform(-0.12, 0.12))
        d += every * R.uniform(0.85, 1.15) * (0.75 + 0.25 * f)
        k += 1


def pothos(z, rs, seed=4, long=1.0, H=0.9):
    mats = pothos_material()
    stem, nt, b = principled("pstem", rough=0.5)
    noisy(nt, b, "#6b8f45", "#86a85a", scale=6)
    R = random.Random(seed)
    top = z
    # a mound on top
    for i in range(8):
        a = i * GOLD + 0.4
        o = np.array([math.cos(a), math.sin(a), 0])
        h = R.uniform(0.24, 0.62)
        P = bez(o * 0.06 + [0, 0, top - 0.02], o * 0.10 + [0, 0, top + h * 0.6], o * 0.28 + [0, 0, top + h], o * R.uniform(0.40, 0.58) + [0, 0, top + h * R.uniform(0.75, 0.98)], 12)
        pothos_vine(P, mats, stem, seed * 10 + i, size=0.40, every=0.21, start=0.22, grow=0.5)
    # vines that go over the rim and hang
    for i, (a, drop, sway) in enumerate([(-2.55, 1.25, -0.10), (-0.55, 1.75, 0.10), (-1.62, 0.95, 0.03), (0.35, 0.75, 0.12), (3.6, 0.8, -0.1)]):
        drop *= long
        o = np.array([math.cos(a), math.sin(a), 0])
        rim = o * (rs + 0.11) + [0, 0, top + 0.16]
        P1 = bez(o * 0.10 + [0, 0, top - 0.02], o * 0.16 + [0, 0, top + 0.26], o * (rs * 0.7) + [0, 0, top + 0.30], rim, 8)
        e = rim + o * 0.10 + np.array([sway, 0, -drop])
        P2 = bez(rim, rim + o * 0.13 + [0, 0, -0.10], e + np.array([-sway * 0.7, 0, drop * 0.45]), e, 14)[1:]
        pothos_vine(np.vstack([P1, P2]), mats, stem, seed * 10 + 20 + i, size=0.37, every=0.225, start=0.42)


# ---------- spider plant ----------
def spider_material():
    rng = np.random.default_rng(21)
    u, v = grid(256, 1024)
    a = abs(u)
    n = value_noise(256, 1024, 22, 2, rng, 3)
    g = mix(hexrgb("#4c8a3c"), hexrgb("#6fae52"), n)
    edge = 0.36 + 0.05 * value_noise(256, 1024, 2, 5, rng, 2)
    st = np.clip((edge - a) * 12, 0, 1) * np.clip(1.0 - (v - 0.9) * 8, 0, 1)
    col = mix(g, hexrgb("#f1f3dc"), st * 0.96)
    lines = 0.5 + 0.5 * np.cos(u * 40)
    return leaf_material("spider", image("sm", col), image("smb", 0.5 + 0.1 * lines - 0.4 * np.exp(-((u / 0.05) ** 2)), True), rough=0.42, coat=0.2, through=0.34, bump_strength=0.3, under="#9cc282")


def rosette(c, n, L, W, mat, seed, lift=0.0, spread=1.0, elev=(0.75, 1.45), curl=(1.5, 2.5)):
    R = random.Random(seed)
    for i in range(n):
        a = i * GOLD + R.uniform(-0.2, 0.2)
        f = i / max(1, n - 1)
        e = elev[1] - (elev[1] - elev[0]) * (1 - f) ** 0.8
        l = L * (0.62 + 0.38 * math.sin(math.pi * (0.25 + 0.65 * (1 - f)))) * R.uniform(0.88, 1.1)
        o = np.array(c) + np.array([math.cos(a), math.sin(a), 0]) * 0.03 * spread
        strap_leaf(f"r{seed}_{i}", l, W * R.uniform(0.85, 1.1), mat, o, a, e, R.uniform(*curl) * (0.75 + 0.45 * (1 - f)), seed=seed * 77 + i, fold=0.42, wob=0.25, curl_pow=1.15)


def spider(z, rs, seed=6, pups=True):
    m = spider_material()
    rosette((0, 0, z), 46, 1.30, 0.050, m, seed, curl=(1.55, 2.7))
    if not pups:
        return
    st, nt, b = principled("runner", rough=0.5)
    noisy(nt, b, "#c9cf8f", "#b2c07a", scale=5)
    for i, (a, reach, h, drop, n) in enumerate([(-0.35, 1.12, 0.62, 0.95, 11), (-2.75, 1.02, 0.70, 0.55, 10), (-1.35, 0.86, 0.34, 1.12, 9)]):
        o = np.array([math.cos(a), math.sin(a), 0])
        e = o * reach + [0, 0, z - drop]
        P = bez([0, 0, z], o * 0.22 + [0, 0, z + h * 1.35], o * reach * 0.98 + [0, 0, z + h * 0.72], e, 26)
        tube(f"run{i}", P, 0.0085, st)
        rosette(e, n + 4, 0.42, 0.024, m, seed + 50 + i, elev=(0.1, 1.2), curl=(1.0, 1.9))


# ---------- snake plant ----------
def snake_materials():
    rng = np.random.default_rng(33)
    out = []
    for k in range(3):
        w, h = 256, 1400
        u, v = grid(w, h)
        a = abs(u)
        jag = value_noise(w, h, 9, 26, rng, 4, 0.55)
        ph = v * 34 + jag * 3.1 + 0.55 * np.cos(u * 3.0)
        band = 0.5 + 0.5 * np.sin(ph * TAU * 0.5)
        band = np.clip((band - 0.50) * 3.6, 0, 1) * (0.72 + 0.28 * jag)
        col = mix(hexrgb("#24492f"), hexrgb("#7d9d74"), band * 0.80)
        col = mix(col, hexrgb("#2f5a38"), value_noise(w, h, 4, 12, rng, 3) * 0.35)
        e = 0.80 + 0.035 * value_noise(w, h, 1, 14, rng, 2)
        col = mix(col, hexrgb("#e0d27c"), np.clip((a - e) * 22, 0, 1))
        out.append(leaf_material(f"snk{k}", image(f"sk{k}", col), None, rough=0.36, coat=0.35, through=0.05))
    return out


def snake(z, rs, seed=8, n=9, scale=1.0):
    ms = snake_materials()
    prof = ([0, 0.04, 0.2, 0.55, 0.82, 0.94, 0.985, 1], [0.62, 0.70, 0.92, 1.0, 0.78, 0.40, 0.12, 0.0])
    spec = [(-1.5, 0.05, 1.95, 0.07, 0.9), (0.1, 0.13, 1.70, 0.15, -0.8), (3.0, 0.14, 1.78, 0.17, 0.7), (-0.75, 0.19, 1.30, 0.22, 1.0), (-2.4, 0.19, 1.42, 0.20, -0.9), (1.55, 0.12, 2.12, 0.08, 0.6), (0.8, 0.20, 1.22, 0.26, -0.6), (2.3, 0.2, 1.36, 0.2, 0.9), (-1.7, 0.25, 0.86, 0.26, 0.5)]
    for i, (a, r, h, lean, tw) in enumerate(spec[:n]):
        o = (r * math.cos(a), r * math.sin(a), z - 0.03)
        # face the camera: start azimuth so the blade's width runs left-right
        ob, _ = strap_leaf(f"sn{i}", h * scale, 0.125 * (0.8 + 0.2 * h / 2), ms[i % 3], (0, 0, 0), math.pi / 2, math.pi / 2, 0.02, seed=seed + i, ny=60, nx=9, fold=-0.34, twist=tw, prof=prof)
        ob.location = o
        ob.rotation_euler = (lean * -math.sin(a) * 1.0, lean * math.cos(a), random.Random(i).uniform(-0.35, 0.35))


# ---------- tradescantia zebrina ----------
def trad_materials():
    rng = np.random.default_rng(44)
    out = []
    for k in range(3):
        w, h = 320, 640
        u, v = grid(w, h)
        a = abs(u)
        n = value_noise(w, h, 10, 3, rng, 3)
        col = mix(hexrgb("#4b2a55"), hexrgb("#3f5b48"), np.clip(0.25 + n * 0.8 - 0.25 * k * 0.5, 0, 1))
        silver = np.exp(-(((a - 0.47 - 0.05 * np.sin(v * 9 + k)) / 0.17) ** 2)) * np.clip(v * 9, 0, 1) * np.clip((0.97 - v) * 9, 0, 1)
        col = mix(col, hexrgb("#c3d3c6"), silver * 0.90)
        col = mix(col, hexrgb("#6d3b76"), np.exp(-((u / 0.10) ** 2)) * 0.8)
        out.append(leaf_material(f"tr{k}", image(f"ti{k}", col), image(f"tib{k}", 0.5 - 0.35 * np.exp(-((u / 0.05) ** 2)) + 0.05 * np.cos(u * 46), True), rough=0.40, coat=0.25, through=0.24, through_tint=(1.3, 0.75, 1.25), under="#7c3f86"))
    return out


TRAD_OUT = [0.30, 0.55, 0.76, 0.88, 0.95, 1.0, 0.95, 0.82, 0.62, 0.39, 0.18, 0.07, 0.0]


def trad(z, rs, seed=15, stems=13, long=1.0):
    ms = trad_materials()
    st, nt, b = principled("tstem", rough=0.45)
    noisy(nt, b, "#7a4b78", "#8f7a6a", scale=6)
    R = random.Random(seed)
    for i in range(stems):
        a = i * GOLD + 0.2
        o = np.array([math.cos(a), math.sin(a), 0])
        front = -math.sin(a)
        hang = i % 3 != 0
        r0 = rs * R.uniform(0.15, 0.6)
        s0 = o * r0 + [0, 0, z - 0.02]
        if hang:
            drop = R.uniform(0.25, 0.75) * long * (1.15 if front > 0 else 0.7)
            rim = o * (rs + R.uniform(0.16, 0.30)) + [0, 0, z + R.uniform(0.14, 0.30)]
            e = rim + o * 0.16 + np.array([0, 0, -drop])
            P = np.vstack([bez(s0, s0 + [0, 0, 0.26], rim + [0, 0, 0.14] - o * 0.12, rim, 9), bez(rim, rim + o * 0.10 + [0, 0, -0.08], e + [0, 0, drop * 0.4], e, 10)[1:]])
        else:
            h = R.uniform(0.34, 0.62)
            P = bez(s0, s0 + [0, 0, h * 0.6], s0 + o * 0.12 + [0, 0, h * 0.9], s0 + o * R.uniform(0.18, 0.40) + [0, 0, h], 12)
        P = np.array(P)
        cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        tube(f"ts{i}", P, np.linspace(0.016, 0.010, len(P)), st)
        d, k = 0.12, 0
        while d < cum[-1] + 0.02:
            p = np.array([np.interp(d, cum, P[:, c]) for c in range(3)])
            q = np.array([np.interp(d + 0.04, cum, P[:, c]) for c in range(3)])
            t = q - p
            if np.linalg.norm(t) < 1e-6:
                t = P[-1] - P[-2]
            t = t / np.linalg.norm(t)
            sd = np.cross(t, [0, -1, 0.25])
            sd /= np.linalg.norm(sd) + 1e-9
            sgn = 1 if k % 2 else -1
            f = 1 - 0.45 * (d / cum[-1]) ** 2
            s = 0.245 * f * R.uniform(0.88, 1.12)
            fw = sd * sgn * 0.95 + t * 0.55 + np.array([0, -0.25, -0.10])
            up = np.array([-0.3, -0.75, 0.75]) - t * 0.25 + np.array([R.uniform(-0.25, 0.25), 0, 0])
            heart_leaf(f"tl{i}_{k}", s, s * 0.24, ms[(i + k) % 3], frame(p, fw, up), lobe=0.05, fold=0.35, droop=0.55, wave=0.02, seed=i * 40 + k, ny=26, nx=7, out=TRAD_OUT)
            d += 0.098 * R.uniform(0.85, 1.15)
            k += 1


# ---------- a pothos cutting in a jar ----------
def clear(name, tint, rough, edge):
    """Thin clear glass or water: you see straight through it, and only the edges catch the light."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    for n in list(N):
        if n.type == "BSDF_PRINCIPLED":
            N.remove(n)
    t, g, x = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeBsdfAnisotropic"), N.new("ShaderNodeMixShader")
    lw, pw, ml = N.new("ShaderNodeLayerWeight"), N.new("ShaderNodeMath"), N.new("ShaderNodeMath")
    lw.inputs["Blend"].default_value = 0.5
    pw.operation, ml.operation = "POWER", "MULTIPLY_ADD"
    pw.inputs[1].default_value = 3.2
    ml.inputs[1].default_value, ml.inputs[2].default_value = edge, 0.035
    t.inputs[0].default_value = (*tint, 1)
    g.inputs["Roughness"].default_value = rough
    out = next(n for n in N if n.type == "OUTPUT_MATERIAL")
    L.new(lw.outputs["Facing"], pw.inputs[0])
    L.new(pw.outputs[0], ml.inputs[0])
    L.new(ml.outputs[0], x.inputs[0])
    L.new(t.outputs[0], x.inputs[1])
    L.new(g.outputs[0], x.inputs[2])
    L.new(x.outputs[0], out.inputs["Surface"])
    return m


def jar_cutting(seed=2, leaves=3, roots=True):
    glass = clear("glass", (0.985, 0.995, 0.99), 0.06, 0.42)
    water = clear("water", (0.90, 0.965, 0.95), 0.03, 0.16)
    R, H, w = 0.36, 0.98, 0.022
    p = [(0, 0), (R, 0), (R, H * 0.74), (R * 0.80, H * 0.86), (R * 0.80, H), (R * 0.80 - w, H), (R * 0.80 - w, H * 0.865), (R - w, H * 0.73), (R - w, 0.045), (0, 0.045)]
    g = [lathe("jar", round_profile(p, 0.05, 8), glass)]
    for zz in (H * 0.93, H * 0.965):
        t = [(R * 0.80 + 0.011 * math.cos(q), zz + 0.008 * math.sin(q)) for q in np.linspace(0, TAU, 14)]
        g.append(lathe("lip", t, glass))
    hw = H * 0.60
    g.append(lathe("water", [(0, 0.047), (R - w + 0.001, 0.047), (R - w + 0.001, hw), (R - w - 0.012, hw - 0.006), (0, hw - 0.008)], water))
    for o in g:
        o.visible_shadow = False
    mats = pothos_material()
    stem, nt3, b3 = principled("cstem", rough=0.5)
    noisy(nt3, b3, "#6b8f45", "#86a85a", scale=6)
    P = bez((0.05, 0.02, 0.17), (0.02, 0, 0.55), (-0.10, 0.02, 0.95), (-0.02, 0, 1.36), 18)
    tube("cut", P, np.linspace(0.018, 0.013, len(P)), stem)
    spec = [(0.80, (0.62, -0.10, 1.38), 0.50, 0.9), (0.93, (-0.60, -0.16, 1.56), 0.54, -0.9), (1.0, (0.16, -0.05, 1.86), 0.44, 0.25), (0.88, (-0.35, 0.1, 1.95), 0.36, -0.4)][:leaves]
    for i, (f, tip, s, dx) in enumerate(spec):
        a = P[min(len(P) - 1, int(f * (len(P) - 1)))]
        tip = np.array(tip)
        tube(f"cp{i}", bez(a, a + [0, 0, 0.12], tip - [dx * 0.10, 0, 0.02], tip, 8), 0.0095, stem)
        heart_leaf(f"cl{i}", s, s * 0.44, mats[i % 3], frame(tip, (dx, -0.35, -0.50), (-0.25 + dx * 0.15, -1.0, 0.75)), lobe=0.18, fold=0.13, droop=0.5, wave=0.05, seed=seed + i)
    if roots:
        rm, nt4, b4 = principled("root", "#f0ead6", rough=0.6, sss=0.1)
        Rn = random.Random(seed)
        for i in range(17):
            a, h0 = Rn.uniform(0, TAU), Rn.uniform(0.20, 0.42)
            j = np.argmin(abs(P[:, 2] - h0))
            s = P[j]
            l = Rn.uniform(0.10, 0.25)
            e = np.array([0.03 + math.cos(a) * l, math.sin(a) * l, max(0.07, h0 - Rn.uniform(0.10, 0.36))])
            tube(f"root{i}", bez(s, s + [math.cos(a) * 0.07, math.sin(a) * 0.07, 0.01], e + [0, 0, 0.12], e, 10), np.linspace(0.0062, 0.0022, 10), rm)


# ---------- three more, for a fuller community ----------
OVAL = [0.0, 0.26, 0.50, 0.70, 0.84, 0.96, 1.0, 0.95, 0.80, 0.55, 0.29, 0.12, 0.0]


def ficus(z, rs, seed=3, n=13, scale=1.0):
    rng = np.random.default_rng(61)
    u, v = grid(512, 1024)
    vn = np.zeros_like(u)
    for i in range(26):
        c = i / 26 + 0.10 * abs(u)
        vn = np.maximum(vn, np.exp(-(((v - c) / 0.003) ** 2)) * 0.5)
    mid = np.exp(-((u / 0.03) ** 2))
    col = mix(hexrgb("#17382a"), hexrgb("#2c5a3c"), value_noise(512, 1024, 4, 6, rng, 4))
    col = mix(mix(col, hexrgb("#4d7a55"), vn * 0.35), hexrgb("#a6b98a"), mid * 0.75)
    lm = leaf_material("fic", image("fi", col), image("fib", 0.5 - 0.5 * mid - 0.12 * vn, True), rough=0.24, coat=0.6, through=0.10, bump_strength=0.5, under="#7c9a72")
    st, nt, b = principled("fstem", rough=0.7)
    noisy(nt, b, "#6e5a43", "#8a745a", scale=8)
    R = random.Random(seed)
    P = bez((0, 0, z - 0.03), (0.03, 0, z + 0.6), (-0.06, 0, z + 1.1), (0.02, 0, z + 1.62 * scale), 20)
    tube("fst", P, np.linspace(0.032, 0.018, len(P)), st)
    for i in range(n):
        t = 0.10 + 0.90 * i / (n - 1)
        p = np.array([np.interp(t, np.linspace(0, 1, len(P)), P[:, c]) for c in range(3)])
        a = i * GOLD + 0.5
        o = np.array([math.cos(a), math.sin(a) * 0.8, 0])
        lift = -0.25 + 1.0 * t**1.6
        j = p + o * 0.11 + np.array([0, 0, 0.05])
        tube(f"fp{i}", bez(p, p + o * 0.04 + [0, 0, 0.03], j - o * 0.03, j, 6), 0.011, st)
        s = (0.60 - 0.16 * t) * R.uniform(0.92, 1.08) * scale
        heart_leaf(f"fl{i}", s, s * 0.27, lm, frame(j, o * 0.95 + np.array([0, -0.12, lift]), np.array([-0.25, -0.65, 0.95]) - o * lift * 0.7), lobe=0.0001, fold=0.18, droop=0.45, wave=0.02, seed=seed + i, out=OVAL)


def aloe(z, rs, seed=9, n=24):
    rng = np.random.default_rng(71)
    u, v = grid(200, 800)
    col = mix(hexrgb("#5f8f78"), hexrgb("#86b195"), value_noise(200, 800, 3, 6, rng, 3))
    sp = value_noise(200, 800, 26, 60, rng, 1)
    col = mix(col, hexrgb("#dfeade"), np.clip((sp - 0.80) * 14, 0, 1) * 0.8 * (v < 0.8))
    col = mix(col, hexrgb("#c98f6d"), np.clip((v - 0.93) * 12, 0, 1) * 0.6)
    m = leaf_material("aloe", image("ao", col), None, rough=0.45, coat=0.15, through=0.08)
    prof = ([0, 0.1, 0.4, 0.75, 0.93, 1], [1.0, 1.0, 0.82, 0.42, 0.13, 0.0])
    R = random.Random(seed)
    for i in range(n):
        f = i / (n - 1)
        a = i * GOLD
        o = np.array([math.cos(a), math.sin(a), 0]) * (0.10 - 0.07 * f) + [0, 0, z + 0.02 + 0.05 * f]
        strap_leaf(f"al{i}", (0.98 - 0.30 * f) * R.uniform(0.9, 1.08), 0.085 * (1 - 0.35 * f), m, o, a, 0.55 + 0.90 * f, -0.30 + 0.25 * R.random(), seed=seed + i, fold=0.62, prof=prof, ny=26)


def cactus(z, rs, seed=2):
    m, nt, b = principled("cac", rough=0.55, coat=0.1, sss=0.08, sss_color=(0.4, 0.8, 0.3))
    noisy(nt, b, "#4f8659", "#6da573", scale=4, bump=0.06, bump_scale=40)
    sp, nt2, b2 = principled("spine", "#f3ead2", rough=0.6)
    fl, nt3, b3 = principled("bloom", "#f08a86", rough=0.5, sss=0.2, sss_color=(1, 0.4, 0.4))
    R = random.Random(seed)
    for k, (x, y, r, h, ribs) in enumerate([(0.02, 0.0, 0.205, 1.28, 13), (-0.27, -0.05, 0.135, 0.72, 11), (0.26, -0.08, 0.120, 0.52, 11)]):
        V, F = [], []
        ny, seg = 60, ribs * 12
        for j in range(ny):
            t = j / (ny - 1)
            zz = h * t
            rr = r * (min(1, 0.80 + t * 1.2)) * math.sqrt(max(0.0, 1 - max(0, (t - (1 - r / h * 1.1)) / (r / h * 1.1)) ** 2))
            for i in range(seg):
                a = TAU * i / seg
                q = rr * (1 + 0.13 * abs(math.cos(a * ribs / 2)) ** 0.8 - 0.07)
                V.append((x + q * math.cos(a), y + q * math.sin(a), z - 0.02 + zz))
        for j in range(ny - 1):
            for i in range(seg):
                a, b_ = j * seg + i, j * seg + (i + 1) % seg
                F.append((a, b_, b_ + seg, a + seg))
        add_mesh(f"cact{k}", V, F, None, m)
        for i in range(ribs):
            a = TAU * i / ribs
            if math.sin(a) > 0.35:
                continue
            for j in range(int(h / 0.085)):
                t = (j + 0.7) * 0.085 / h
                if t > 0.93:
                    continue
                rr = r * (min(1, 0.80 + t * 1.2)) * math.sqrt(max(0.0, 1 - max(0, (t - (1 - r / h * 1.1)) / (r / h * 1.1)) ** 2)) * 1.065
                p = np.array([x + rr * math.cos(a), y + rr * math.sin(a), z - 0.02 + h * t])
                for q in range(4):
                    d = np.array([math.cos(a + R.uniform(-0.9, 0.9)), math.sin(a + R.uniform(-0.9, 0.9)), R.uniform(-0.6, 0.8)]) * 0.045
                    tube(f"s{k}_{i}_{j}_{q}", [p, p + d * 0.5, p + d], [0.0022, 0.0018, 0.0006], sp, res=2)
    c = np.array([0.02, -0.03, z + 1.245])
    for i in range(11):
        a = TAU * i / 11
        heart_leaf(f"bl{i}", 0.12, 0.030, fl, frame(c + [0.02 * math.cos(a), 0.02 * math.sin(a), 0], (math.cos(a), math.sin(a), 0.9), (-math.cos(a), -math.sin(a), 0.9)), lobe=0.0001, fold=0.1, droop=0.7, seed=i, ny=14, nx=5, out=OVAL)


# ---------- a pot sliced open, so you can see how far down to feel ----------
def cut_pot(R, H, taper, color, color2, moist=False, wall=0.045, inch=0.17):
    r0 = R * taper
    hole = 0.055  # a drainage hole, so the water has somewhere to go
    p = [(hole, 0.0)] + round_profile([(hole, 0), (r0, 0), (R, H), (R - wall, H), (r0 - wall, 0.06), (hole, 0.06)], 0.022)[1:-1] + [(hole, 0.06)]
    m, nt, b = principled("pot", color, rough=0.34, coat=0.5, coat_rough=0.12)
    noisy(nt, b, color, color2, scale=2.5, bump=0.03, bump_scale=30)
    seg = 72
    V, F, n = [], [], len(p)
    for k in range(seg + 1):
        a = math.pi * k / seg
        for r, zz in p:
            V.append((r * math.cos(a), r * math.sin(a), zz))
    for k in range(seg):
        for i in range(n - 1):
            a, b_ = k * n + i, (k + 1) * n + i
            F.append((a, b_, b_ + 1, a + 1))
    add_mesh("pot", V, F, None, m)
    rim, nt2, b2 = principled("potcut", "#c98d68", rough=0.9)
    noisy(nt2, b2, "#c08561", "#cf9672", scale=14, bump=0.1, bump_scale=80)
    for s in (1, -1):
        add_mesh("pot", [(s * r, -0.001, zz) for r, zz in p], [tuple(range(n))], None, rim, smooth=False)
    # the soil face
    rng = np.random.default_rng(4)
    w, h = 1400, 1100
    hs = H - 0.085
    gx, gz = np.meshgrid(np.linspace(-1, 1, w), np.linspace(0, 1, h))
    n1 = value_noise(w, h, 40, 32, rng, 5, 0.62)
    n2 = value_noise(w, h, 6, 5, rng, 3)
    wet = mix(hexrgb("#1f140d"), hexrgb("#4a3322"), np.clip((n1 - 0.25) * 1.5, 0, 1))
    dry = mix(hexrgb("#7a5b40"), hexrgb("#b99772"), np.clip((n1 - 0.25) * 1.5, 0, 1))
    depth = (1 - gz) * (hs - 0.06)
    line = (0.0 if moist else inch * 1.18) + (n2 - 0.5) * 0.06
    k = np.clip((line - depth) / 0.05 + 0.5, 0, 1) if not moist else np.zeros_like(depth)
    col = mix(wet, dry, k)
    for i in range(420):  # grit and perlite
        cx, cy, rr = rng.integers(0, w), rng.integers(0, h), rng.integers(3, 12)
        yy, xx = np.ogrid[max(0, cy - rr) : min(h, cy + rr), max(0, cx - rr) : min(w, cx + rr)]
        mk = (xx - cx) ** 2 + ((yy - cy) * 1.25) ** 2 < rr * rr
        c = hexrgb(["#e9e3d6", "#9a7c5d", "#6a4d36", "#cfc3ac"][rng.integers(0, 4)])
        reg = col[max(0, cy - rr) : min(h, cy + rr), max(0, cx - rr) : min(w, cx + rr)]
        reg[mk] = reg[mk] * 0.25 + c * 0.75
    sm, nt3, b3 = principled("soilface", rough=0.95 if not moist else 0.7, spec=0.25)
    ti = nt3.nodes.new("ShaderNodeTexImage")
    ti.image = image("soilface", col)
    nt3.links.new(ti.outputs[0], b3.inputs["Base Color"])
    bi = nt3.nodes.new("ShaderNodeTexImage")
    bi.image = image("soilfaceb", n1, True)
    bn = nt3.nodes.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value, bn.inputs["Distance"].default_value = 0.9, 0.03
    nt3.links.new(bi.outputs[0], bn.inputs["Height"])
    nt3.links.new(bn.outputs[0], b3.inputs["Normal"])
    rb, rt = r0 - wall, R - wall * 1.15
    nx, nz = 60, 40
    V, UV, F = [], [], []
    for j in range(nz + 1):
        t = j / nz
        rr = rb + (rt - rb) * t
        for i in range(nx + 1):
            x = -1 + 2 * i / nx
            V.append((x * rr, -0.002, 0.06 + (hs - 0.06) * t + (0.012 * math.sin(i * 1.7) + 0.008 * math.sin(i * 0.63)) * (t == 1)))
            UV.append((x * rr / rt * 0.5 + 0.5, t))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            F.append((a, a + 1, a + nx + 2, a + nx + 1))
    add_mesh("soil", V, F, UV, sm)
    rm, nt4, b4 = principled("rootm", "#ede2c6", rough=0.6)
    Rn = random.Random(8)
    for i in range(24):
        x0 = Rn.uniform(-0.09, 0.09)
        ex, ez = Rn.uniform(-0.92, 0.92) * rb, Rn.uniform(0.10, 0.52) * H
        if abs(ex) < 0.12:
            ez *= 0.6
        P = bez((x0, -0.004, hs - 0.02), (x0 * 1.6 + ex * 0.2, -0.007, hs - 0.18), (ex * 0.9, -0.007, ez + 0.16), (ex, -0.004, ez), 14)
        P[:, 0] += np.sin(np.linspace(0, 9, 14) + i) * 0.008
        tube("soil", P, np.linspace(Rn.uniform(0.006, 0.011), 0.002, 14), rm)
    return hs, rt
