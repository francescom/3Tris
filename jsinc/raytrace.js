///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         RAY TRACED GRAPHICS, plain WebGL 2, no libraries
///				Only draws: rules and state are the globals of 3tris.js
//
//				The well is a small grid of cells: for each pixel the graphics card
//				follows the light from cell to cell, so shadows, reflections and
//				refractions are computed, not faked.
//
//				Coordinates are those of the game: a cell is 1 wide, x goes right,
//				y down, z into the well. The mouth is at z=0, the bottom at z=8,
//				and there are 6 more layers of cells above the mouth.

const N = window.GameCellsXY;
const D = window.GameCellsZ;
const UP = 6;
const LAYERS = D + UP;

// Same view as the classic graphics: cells of 144 in a square of VIEW_SIZE, eye at 1000
const VIEW_HALF = window.VIEW_SIZE / 2 / 144;
const EYE = 1000 / 144;

// From the lightest to the best. scale: real pixels for each page pixel, at most;
// bounce: 1 real reflections, 0 only of the studio, -1 also no shadow of the piece
const QUALITY = [
	{ scale: 0.66, bounce: -1 },
	{ scale: 1, bounce: 0 },
	{ scale: 1.25, bounce: 1 },
	{ scale: 2, bounce: 1, smooth: true }
];
const BEST = QUALITY.length - 1;
const QUALITY_ID = "ray_quality_3tris";

// Average milliseconds for a frame
const SLOW = 30, FAST = 20, HOPELESS = 45;

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

// Direct3D, that is every browser on Windows, copies each function wherever it is called and
// unrolls the loops of known length: compiling can take minutes. So march() is called only in
// two places, all the rays go through one loop, and the long loops end at a uniform.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

const int N = ${N}, D = ${D}, UP = ${UP};
const float SIDE = float(N), DEPTH = float(D);
const float IOR = 1.22;
uniform float uLost;				// the last piece lights up
const vec3 AMBER = vec3(1., .78, .22);
const vec3 LIGHT = vec3(1.2, .9, -7.5);

uniform vec2 uRes, uView, uCenter;
uniform float uPixel;				// size of a pixel, one cell away from the eye
uniform vec3 uEye;
uniform mat3 uToField;
uniform uint uLayer[${LAYERS}];		// one bit for each cell
uniform vec3 uColor[${LAYERS}];
uniform mat3 uPieceInv;
uniform vec3 uPiecePos;
uniform float uPieceScale;			// 0: no piece
uniform vec3 uCubes[8];				// the piece, then where it would land
uniform float uLandOn;
uniform float uInner;				// strength of the lines between the cubes of a piece
uniform vec2 uFlash[4];				// depth, strength
uniform int uSamples, uBounce;
uniform int uSteps, uRays;			// always the same: limits of the loops
out vec4 outColor;


// ---------- the grid

bool solid(ivec3 c) {
	return ((uLayer[c.z + UP] >> uint(c.y * N + c.x)) & 1u) == 1u;
}

// Also the walls, for the shade in the corners
float filled(ivec3 c) {
	if (c.z < -UP) return 0.;
	if (c.z >= D) return 1.;
	if (min(c.x, c.y) < 0 || max(c.x, c.y) >= N) return c.z < 0 ? 0. : 1.;
	return solid(c) ? 1. : 0.;
}

struct Hit { int kind; float t; vec3 n; ivec3 cell, air; };	// kind 0: nothing, 1: block, 2: wall

vec3 safeDir(vec3 d) { return mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6))); }

Hit march(vec3 ro, vec3 rd) {
	Hit h = Hit(0, 1e9, vec3(0.), ivec3(0), ivec3(0));
	rd = safeDir(rd);
	vec3 inv = 1. / rd, sg = sign(rd);
	vec3 a = (vec3(0., 0., -float(UP)) - ro) * inv, b = (vec3(SIDE, SIDE, DEPTH) - ro) * inv;
	vec3 lo = min(a, b), hi = max(a, b);
	float t = max(max(lo.x, lo.y), lo.z), end = min(min(hi.x, hi.y), hi.z);
	bool inside = end > max(t, 0.);
	vec3 n = vec3(0.);
	if (t > 0.) {
		n = -sg * (lo.x == t ? vec3(1., 0., 0.) : lo.y == t ? vec3(0., 1., 0.) : vec3(0., 0., 1.));
		// From outside one can only enter above the mouth
		if (ro.z + rd.z * t > 0.) inside = false;
	} else t = 0.;
	if (inside) {
		ivec3 c = clamp(ivec3(floor(ro + rd * (t + 1e-4))), ivec3(0, 0, -UP), ivec3(N - 1, N - 1, D - 1));
		ivec3 air = c + ivec3(n), st = ivec3(sg);
		vec3 next = (vec3(c) + max(sg, 0.) - ro) * inv, dt = abs(inv);
		int kind = 0;
		for (int i = 0; i < uSteps; i++) {
			if (solid(c)) { kind = 1; break; }
			air = c;
			vec3 go = next.x < next.y && next.x < next.z ? vec3(1., 0., 0.) : next.y < next.z ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
			t = dot(next, go);
			next += dt * go;
			c += st * ivec3(go);
			n = -sg * go;
			if (c.z < -UP) break;
			if (c.z >= D || min(c.x, c.y) < 0 || max(c.x, c.y) >= N) {
				if (ro.z + rd.z * t >= 0.) kind = 2;
				break;
			}
		}
		if (kind != 0) h = Hit(kind, t, n, c, air);
	}
	return h;
}


// ---------- the falling piece: 4 cubes joined in one solid

struct Spans { vec4 near, far; };

Spans pieceSpans(vec3 q, vec3 d) {
	Spans s;
	vec3 inv = 1. / safeDir(d);
	for (int i = 0; i < 4; i++) {
		vec3 a = (uCubes[i] - .5 - q) * inv, b = (uCubes[i] + .5 - q) * inv;
		vec3 lo = min(a, b), hi = max(a, b);
		s.near[i] = max(max(lo.x, lo.y), lo.z);
		s.far[i] = min(min(hi.x, hi.y), hi.z);
	}
	return s;
}

vec3 toPiece(vec3 p) { return uPieceInv * (p - uPiecePos) / uPieceScale; }

float pieceEnter(vec3 q, vec3 d, out int cube) {
	Spans s = pieceSpans(q, d);
	float t = 1e9;
	cube = 0;
	for (int i = 0; i < 4; i++)
		if (s.near[i] > 0. && s.near[i] < s.far[i] && s.near[i] < t) { t = s.near[i]; cube = i; }
	return t;
}

// From a point inside, or on the surface, to where the solid ends
float pieceLeave(vec3 q, vec3 d, out int cube) {
	Spans s = pieceSpans(q, d);
	float t = 0.;
	cube = 0;
	vec4 ok = vec4(lessThan(s.near, s.far));
	for (int k = 0; k < uRays; k++) {
		vec4 f = s.far * ok * vec4(lessThanEqual(s.near, vec4(t + 2e-3)));
		float far = max(max(f.x, f.y), max(f.z, f.w));
		if (far <= t + 1e-4) break;
		t = far;
		cube = f.x == far ? 0 : f.y == far ? 1 : f.z == far ? 2 : 3;
	}
	return t;
}

vec3 faceNormal(vec3 local) {
	vec3 a = abs(local);
	return sign(local) * (a.x > a.y && a.x > a.z ? vec3(1., 0., 0.) : a.y > a.z ? vec3(0., 1., 0.) : vec3(0., 0., 1.));
}

// set: 0 the piece, 4 where it would land
bool isAt(int k, vec3 c) {
	vec3 d = abs(uCubes[k] - c);
	return max(max(d.x, d.y), d.z) < .1;
}

bool has(int set, vec3 c) {
	return isAt(set, c) || isAt(set + 1, c) || isAt(set + 2, c) || isAt(set + 3, c);
}

float seam(int set, vec3 c, vec3 n, vec3 local, vec3 axis) {
	if (dot(abs(n), axis) > .5 || dot(abs(local), axis) < .4) return 1.;
	vec3 next = c + sign(local) * axis;
	return has(set, next) && !has(set, next + n) ? uInner : 1.;
}

// How visible are the edges near a point of the solid, for each direction:
// 1 if there is a corner, uInner where the surface goes on flat on the next cube
vec3 seams(int set, vec3 c, vec3 n, vec3 local) {
	return vec3(seam(set, c, n, local, vec3(1., 0., 0.)), seam(set, c, n, local, vec3(0., 1., 0.)), seam(set, c, n, local, vec3(0., 0., 1.)));
}

float solidLine(vec3 n, vec3 local, vec3 seam, float width, float blur) {
	vec3 k = (1. - smoothstep(width, width + blur, .5 - abs(local) + abs(n))) * seam;
	return max(max(k.x, k.y), k.z);
}

// Rounds the corners by bending the normal near the edges
vec3 bevel(vec3 n, vec3 local, float width) {
	vec3 k = clamp(1. - (.5 - abs(local)) / width, 0., 1.) * (1. - abs(n));
	return normalize(n + sign(local) * k * k * .8);
}

float edgeLine(vec3 n, vec3 local, float width, float blur) {
	vec3 e = .5 - abs(local) + abs(n);
	return 1. - smoothstep(width, width + blur, min(min(e.x, e.y), e.z));
}


// ---------- light

// A dark studio with some bright panels
vec3 studio(vec3 d) {
	vec3 c = mix(vec3(.03, .035, .05), vec3(.10, .12, .16), .5 - .5 * d.z);
	if (d.z < -.05) {
		vec2 p = d.xy / -d.z;
		vec2 a = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(-.45, -.75)) - vec2(.75, .28));
		vec2 b = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(1.25, .2)) - vec2(.22, .9));
		vec2 e = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(-1.6, .7)) - vec2(.3, .6));
		c += a.x * a.y * vec3(3.2) + b.x * b.y * vec3(.9, 1.3, 2.) + e.x * e.y * vec3(1.5, 1., .5);
	}
	return c;
}

float cornerShade(Hit h, vec3 p) {
	ivec3 u = h.n.x != 0. ? ivec3(0, 1, 0) : ivec3(1, 0, 0);
	ivec3 v = h.n.z != 0. ? ivec3(0, 1, 0) : ivec3(0, 0, 1);
	vec3 l = p - vec3(h.air);
	vec2 f = clamp(vec2(dot(l, vec3(u)), dot(l, vec3(v))), 0., 1.);
	float s0 = filled(h.air - u), s1 = filled(h.air + u), t0 = filled(h.air - v), t1 = filled(h.air + v);
	float c00 = max(filled(h.air - u - v), s0 * t0), c10 = max(filled(h.air + u - v), s1 * t0);
	float c01 = max(filled(h.air - u + v), s0 * t1), c11 = max(filled(h.air + u + v), s1 * t1);
	float shade = mix(mix(s0 + t0 + c00, s1 + t0 + c10, f.x), mix(s0 + t1 + c01, s1 + t1 + c11, f.x), f.y) / 3.;
	return 1. - .7 * shade;
}

vec3 lightAt(vec3 p, vec3 n) {
	vec3 l = LIGHT - p;
	float r = length(l);
	l /= r;
	float k = dot(n, l);
	if (k <= 0.) return vec3(0.);
	if (march(p, l).kind == 1) return vec3(0.);
	vec3 c = vec3(1., .97, .92) * k * 2.1 / (1. + r * r / 160.);
	if (uPieceScale > 0. && uBounce >= 0) {
		int i;
		vec3 q = toPiece(p), d = uPieceInv * l / uPieceScale;
		// Colored shadow of the glass
		if (pieceEnter(q, d, i) < r) c *= vec3(.62, .43, .12);
	}
	return c;
}

// Color of a surface without reflections; gives also the bent normal and how much it reflects
vec3 surface(Hit h, vec3 p, vec3 rd, float dist, out vec3 n, out float mirror) {
	vec3 base, local = p - vec3(h.cell) - .5;
	float px = uPixel * dist;
	n = h.n;
	if (h.kind == 1) {
		n = bevel(h.n, local, .08);
		base = uColor[h.cell.z + UP] * (1. - .75 * edgeLine(h.n, local, .006, .012 + px));
		mirror = .05;
	} else {
		vec3 g = abs(fract(p + .5) - .5) + abs(h.n);
		float line = 1. - smoothstep(.006, .012 + px * 1.5, min(min(g.x, g.y), g.z));
		base = mix(vec3(.050, .058, .078), vec3(.22, .26, .33), line * .8);
		mirror = .09;
	}
	mirror += (h.kind == 1 ? .35 : .26) * pow(1. - clamp(-dot(rd, n), 0., 1.), 4.);
	vec3 q = p + h.n * 2e-3;
	vec3 c = base * (lightAt(q, n) + vec3(.32, .36, .46) * cornerShade(h, p));
	// A completed layer lights up the walls and the blocks around it, then fades
	for (int k = 0; k < uRays; k++) if (uFlash[k].y > 0.) {
		float d = p.z - uFlash[k].x - .5;
		c += (base * 5. + .04) * vec3(1., .8, .4) * uFlash[k].y * uFlash[k].y * exp(-d * d * 1.2);
	}
	return c;
}

// What is seen where there is neither a block nor a wall
vec3 outside(vec3 ro, vec3 rd) {
	float k = 1., add = 0.;
	if (rd.z > 0. && ro.z < 0.) {
		vec2 p = abs((ro - rd * (ro.z / rd.z)).xy - SIDE / 2.) - SIDE / 2.;
		float e = max(p.x, p.y);
		rd = reflect(rd, normalize(vec3(0., 0., -1.) + vec3(.35) * (e / .13 - .5)));
		k = e > .13 ? 0. : .6;
		add = e > .13 ? 0. : .05;
	}
	return studio(rd) * k + add;
}

// What kind of look is a ray
const int EYES = 0;		// from the eye
const int GLASS = 1;	// the same, after the glass of the piece
const int GLANCE = 2;	// what is seen in a reflection: it does not reflect again

vec3 pixel(vec2 xy) {
	vec2 s = (xy / uRes * 2. - 1.) * uView - uCenter;
	vec3 eyeDir = uToField * normalize(vec3(s.x, -s.y, ${EYE.toFixed(5)}));
	vec3 c = vec3(0.);

	// The ray to follow now, and how much of it is seen
	vec3 ro = uEye, rd = eyeDir, part = vec3(1.);
	float dist = 0.;
	int look = EYES;
	// The reflection on the glass waits until what is behind is done
	vec3 waitRo = vec3(0.), waitRd = vec3(0., 0., 1.);
	float waitPart = 0., waitDist = 0.;

	for (int ray = 0; ray < uRays; ray++) {
		Hit h = march(ro, rd);
		vec3 nextRo = vec3(0.), nextRd = vec3(0., 0., 1.), nextPart = vec3(0.);
		float nextDist = 0.;
		int nextLook = GLANCE;

		float tPiece = 1e9;
		vec3 l = vec3(0.), fn = vec3(0., 0., 1.), edge = vec3(1.);
		if (uPieceScale > 0. && look != GLASS) {
			int i;
			vec3 q = toPiece(ro), d = uPieceInv * rd / uPieceScale;
			tPiece = pieceEnter(q, d, i);
			// The mouth frame can be in front of the piece
			if (look == EYES && tPiece < h.t && h.kind == 0 && rd.z > 0. && tPiece > -ro.z / rd.z) tPiece = 1e9;
			if (tPiece < h.t) {
				l = q + d * tPiece - uCubes[i];
				fn = faceNormal(l);
				edge = seams(0, uCubes[i], fn, l);
			}
		}

		if (look == EYES && tPiece < h.t) {
			mat3 back = transpose(uPieceInv);
			vec3 p = ro + rd * tPiece;
			vec3 n = back * normalize(mix(fn, bevel(fn, l, .07), min(min(edge.x, edge.y), edge.z)));
			float line = solidLine(fn, l, edge, .008, .008 + uPixel * tPiece);
			float mirror = .04 + .7 * pow(1. - clamp(-dot(rd, n), 0., 1.), 4.);

			// Through the glass, with at most one bounce inside
			vec3 dir = refract(rd, n, 1. / IOR), o = p;
			float inside = 0.;
			for (int k = 0; k < uRays / 2; k++) {
				vec3 qo = toPiece(o), qd = uPieceInv * dir / uPieceScale;
				int j;
				float t = pieceLeave(qo, qd, j);
				inside += t;
				o += dir * t;
				vec3 lo = toPiece(o) - uCubes[j], fo = faceNormal(lo);
				vec3 so = seams(0, uCubes[j], fo, lo);
				vec3 no = back * normalize(mix(fo, bevel(fo, lo, .07), min(min(so.x, so.y), so.z)));
				line = max(line, .55 * solidLine(fo, lo, so, .008, .008 + uPixel * tPiece));
				vec3 leave = refract(dir, -no, IOR);
				if (dot(leave, leave) > 0.) { dir = leave; break; }
				dir = k == 0 ? reflect(dir, -(back * fo)) : rd;
			}
			line *= .55 + .4 * uLost;
			c += AMBER * mix((.025 + .6 * uLost) * (1. - mirror), 1.3 + uLost, line);

			nextRo = clamp(o, vec3(2e-3, 2e-3, -${UP - 0.5}), vec3(SIDE - 2e-3, SIDE - 2e-3, DEPTH - 2e-3));
			nextRd = dir;
			nextPart = exp(-inside * vec3(.10, .20, .75)) * (1. - .7 * uLost) * (1. - mirror) * (1. - line);
			nextDist = tPiece;
			nextLook = GLASS;
			mirror *= 1. - line;
			vec3 r = reflect(rd, n);
			if (uBounce > 0) { waitRo = p; waitRd = r; waitPart = mirror; waitDist = tPiece; }
			else c += studio(r) * mirror;
		} else {
			if (tPiece < h.t) {
				// The piece in a reflection is only a tint
				c += part * AMBER * (.03 + .4 * solidLine(fn, l, edge, .012, .02));
				part *= vec3(.8, .66, .3);
			}
			if (h.kind == 0) c += part * outside(ro, rd);
			else {
				vec3 n, p = ro + rd * h.t;
				float m;
				vec3 base = surface(h, p, rd, dist + h.t, n, m);
				vec3 r = reflect(rd, n);
				// A bent normal must not send the reflection into the block
				if (look != GLANCE && dot(r, h.n) < .02) r = normalize(r + h.n * (.02 - dot(r, h.n)));
				if (look != GLANCE) base *= 1. - m;
				c += part * base;
				if (look != GLANCE && uBounce > 0) {
					nextRo = p + h.n * 2e-3;
					nextRd = r;
					nextPart = part * m;
					nextDist = dist + h.t;
				} else c += part * studio(r) * m * (look == GLANCE ? .35 : .5);
			}
		}

		if (nextPart.x > 0.) {
			ro = nextRo; rd = nextRd; part = nextPart; dist = nextDist; look = nextLook;
		} else if (waitPart > 0.) {
			ro = waitRo; rd = waitRd; part = vec3(waitPart); dist = waitDist; look = GLANCE;
			waitPart = 0.;
		} else break;
	}

	// Where the piece would land: always visible, also behind the blocks
	if (uLandOn > 0.) {
		vec3 inv = 1. / safeDir(eyeDir);
		float mark = 0., fill = 0.;
		// The two sides of each cube: first the near one, then the far one
		for (int k = 0; k < uRays * 2; k++) {
			vec3 at = uCubes[4 + k / 2];
			vec3 a = (at - uEye) * inv, b = (at + 1. - uEye) * inv;
			vec3 lo = min(a, b), hi = max(a, b);
			float t0 = max(max(lo.x, lo.y), lo.z), t1 = min(min(hi.x, hi.y), hi.z);
			if (t0 < t1) {
				fill = 1.;
				float t = (k & 1) == 0 ? t0 : t1;
				vec3 l = uEye + eyeDir * t - at - .5, n = faceNormal(l);
				// Not on the faces between two cubes
				if (!has(4, at + n)) mark = max(mark, solidLine(n, l, seams(4, at, n, l), .004, .008 + uPixel * t));
			}
		}
		// Added to what is behind, like a colored light
		c += vec3(1., .36, .06) * uLandOn * (fill * .05 + mark * .10);
	}
	return c;
}

vec3 film(vec3 x) {
	x = clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.);
	return pow(x, vec3(1. / 2.2));
}

void main() {
	vec3 c = vec3(0.);
	// 4 samples on a rotated square, or 1 in the middle
	for (int i = 0; i < uSamples; i++) {
		vec2 at = vec2((i & 1) == 0 ? .125 : -.375, (i & 1) == 0 ? .375 : .125) * (i < 2 ? 1. : -1.);
		if (uSamples == 1) at = vec2(0.);
		c += film(pixel(gl_FragCoord.xy + at));
	}
	outColor = vec4(c / float(uSamples), 1.);
}`;


///////         RENDERER

let renderer = null;	// a promise
export function getRenderer(onFail) {
	if (!renderer) {
		renderer = new RayTracer(onFail).load();
		renderer.catch(() => { renderer = null; });
	}
	return renderer;
}

class RayTracer {

	constructor(onFail) {
		this.onFail = onFail;
		this.canvas = document.createElement("canvas");
		this.canvas.className = "view";
		this.canvas.style.display = "none";
		const gl = this.gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
		if (!gl) throw new Error("WebGL 2 not available");
	}

	async load() {
		const gl = this.gl;
		this.program = await this.compile();
		document.getElementById("container").appendChild(this.canvas);
		this.canvas.addEventListener("webglcontextlost", () => {
			this.stop();
			this.canvas.remove();
			renderer = null;
			this.onFail("context lost");
		});
		gl.useProgram(this.program);
		gl.bindVertexArray(gl.createVertexArray());
		this.at = {};
		for (let i = 0; i < gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS); i++) {
			const name = gl.getActiveUniform(this.program, i).name;
			this.at[name.replace("[0]", "")] = gl.getUniformLocation(this.program, name);
		}

		this.at.uLand = gl.getUniformLocation(this.program, "uCubes[4]");
		gl.uniform1i(this.at.uSteps, 2 * N + LAYERS + 2);
		gl.uniform1i(this.at.uRays, 4);

		this.pieceCount = -1;
		this.flash = new Float32Array(8);
		this.quality = BEST;
		try {
			const saved = parseInt(localStorage.getItem(QUALITY_ID), 10);
			if (saved >= 0 && saved < BEST) this.quality = saved;
		} catch (err) { }
		this.raiseWait = 20;	// seconds of smooth play before trying a better quality
		this.running = false;
		this.frame = this.frame.bind(this);
		this.resize = this.resize.bind(this);
		this.setColors();
		return this;
	}

	// It can take some seconds: the browser does it on its own, and the page is not blocked
	async compile() {
		const gl = this.gl, program = gl.createProgram();
		const parts = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].map(([type, source]) => {
			const s = gl.createShader(type);
			gl.shaderSource(s, source);
			gl.compileShader(s);
			gl.attachShader(program, s);
			return s;
		});
		const parallel = gl.getExtension("KHR_parallel_shader_compile");
		gl.linkProgram(program);
		// Asking for anything else before it is ready would block everything
		while (parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
			await new Promise(done => setTimeout(done, 50));
		}
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			throw new Error(parts.map(s => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(program));
		}
		return program;
	}

	setColors() {
		// The colors of the classic graphics, brighter; the shader wants linear light
		const colors = [];
		for (let k = -UP; k < D; k++) {
			const i = D - 1 - k;
			const c = window.Avg3Color([150, 150, 120], [40, 100, 230], [230, 30, 30], Math.max(0, D - i), D);
			colors.push(...c.map(v => Math.pow(v / 255, 2.2)));
		}
		this.gl.uniform3fv(this.at.uColor, colors);
	}

	setQuality(q) {
		this.quality = q;
		try { localStorage.setItem(QUALITY_ID, q); } catch (err) { }
		this.resize();
	}

	resize() {
		const gl = this.gl, view = window.ViewLayout(), { w, h, side } = view, density = window.devicePixelRatio || 1;
		const level = QUALITY[this.quality], scale = Math.min(density, level.scale);
		this.canvas.width = Math.round(w * scale);
		this.canvas.height = Math.round(h * scale);
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		const at = this.at, cells = 2 * VIEW_HALF / side;	// in a page pixel
		gl.uniform2f(at.uRes, this.canvas.width, this.canvas.height);
		gl.uniform2f(at.uView, cells * w / 2, cells * h / 2);
		gl.uniform2f(at.uCenter, cells * (view.x - w / 2), cells * (h / 2 - view.y));
		gl.uniform1f(at.uPixel, cells / scale / EYE);
		// Screens with big pixels need more samples for smooth edges
		gl.uniform1i(at.uSamples, level.smooth && density < 1.5 ? 4 : 1);
		gl.uniform1i(at.uBounce, level.bounce);
		this.wake();
		this.restartMeter(-0.5);	// the first moments are not reliable
	}

	// Something changed while the game is stopped
	wake() {
		this.idle = 0;
	}

	restartMeter(time) {
		this.meterTime = time;
		this.meterFrames = 0;
	}

	// Measures the speed for about a second at a time, and adapts the quality
	meter(dt) {
		this.meterTime += dt;
		if (this.meterTime <= 0) {
			return;
		}
		this.meterFrames++;
		if (this.meterTime < 1 || this.meterFrames < 5) return;
		const time = this.meterTime, ms = time / this.meterFrames * 1000;
		window.ShowSpeed(Math.round(1000 / ms) + " fps - ray " + this.quality + "/" + BEST);
		this.restartMeter(0);

		if (ms > SLOW) {
			this.smoothTime = 0;
			if (this.quality > 0) {
				// A better quality just tried was too much: wait longer before the next try
				if (this.raised) this.raiseWait *= 2;
				this.raised = false;
				this.setQuality(this.quality - 1);
			} else if (ms > HOPELESS && ++this.hopeless >= 3) {
				this.stop();
				this.onFail("too slow");
			}
			return;
		}
		this.hopeless = 0;
		if (ms > FAST) {
			this.smoothTime = 0;
			return;
		}
		this.smoothTime += time;
		if (this.smoothTime > 5) this.raised = false;
		if (this.quality < BEST && this.smoothTime > this.raiseWait) {
			this.smoothTime = 0;
			this.raised = true;
			this.setQuality(this.quality + 1);
		}
	}

	start() {
		if (this.running) return;
		this.running = true;
		this.last = performance.now();
		this.hopeless = this.smoothTime = 0;
		this.raised = false;
		window.addEventListener("resize", this.resize);
		this.resize();
		requestAnimationFrame(this.frame);
	}

	stop() {
		this.running = false;
		window.removeEventListener("resize", this.resize);
	}

	frame(now) {
		if (!this.running) return;
		requestAnimationFrame(this.frame);
		const real = (now - this.last) / 1000;
		this.last = now;
		// When the game is stopped, finish the animations and then rest
		if (window.GAME_HALTED) {
			this.idle += Math.min(real, 0.1);	// as much as the animations advance
			if (this.idle > 1.5) return;
		} else {
			this.idle = 0;
			if (real > 0) this.meter(Math.min(real, 0.5));
			if (!this.running) return;
		}
		this.draw(Math.min(Math.max(real, 0), 0.1));
	}

	updateCamera() {
		const t = window.Motion.tilt, gl = this.gl;
		const sx = Math.sin(t[0]), cx = Math.cos(t[0]), sy = Math.sin(t[1]), cy = Math.cos(t[1]);
		// Inverse of rotateToCamera() in js_3d_engine.js
		const m = [cy, 0, -sy, -sx * sy, cx, -sx * cy, cx * sy, sx, cx * cy];
		gl.uniformMatrix3fv(this.at.uToField, false, m);
		gl.uniform3f(this.at.uEye, N / 2 - EYE * m[6], N / 2 - EYE * m[7], -EYE * m[8]);
	}

	updateGrid() {
		const bits = new Uint32Array(LAYERS), grid = window.GameGrid;
		for (let i = 0; i < Math.min(LAYERS, grid.length); i++) {
			for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
				if (grid[i][x][y] > 0) bits[LAYERS - 1 - i] |= 1 << (y * N + x);
			}
		}
		this.gl.uniform1uiv(this.at.uLayer, bits);
	}

	updatePiece() {
		const w = window, m = w.Motion, gl = this.gl, at = this.at;
		gl.uniform1f(at.uInner, w.INNER_LINES);
		gl.uniform1f(at.uLost, m.lost);
		if (!w.GameShape) {
			gl.uniform1f(at.uPieceScale, 0);
			gl.uniform1f(at.uLandOn, 0);
			return;
		}
		if (this.pieceCount !== m.count) {
			this.pieceCount = m.count;
			gl.uniform3fv(at.uCubes, m.cubes.flat());
		}
		// The matrix is by rows, WebGL wants columns: so this is already the inverse
		gl.uniformMatrix3fv(at.uPieceInv, false, w.QuatMatrix(m.turn));
		gl.uniform3fv(at.uPiecePos, m.position);
		// A little smaller than its cells, so that it never touches walls and blocks
		gl.uniform1f(at.uPieceScale, m.grow * 0.985);

		const landing = w.LandingVisible();
		gl.uniform1f(at.uLandOn, landing ? 1 : 0);
		if (landing) {
			const z = w.LandingZ();
			gl.uniform3fv(at.uLand, w.GameShape.map(c => [w.GameX + c[0], w.GameY + c[1], z + c[2]]).flat());
		}
	}

	updateFlash() {
		this.flash.fill(0);
		window.Motion.flashes.slice(0, 4).forEach((f, k) => {
			this.flash[k * 2] = f.z;
			this.flash[k * 2 + 1] = f.power;
		});
		this.gl.uniform2fv(this.at.uFlash, this.flash);
	}

	draw(dt) {
		window.MotionUpdate(dt);
		this.updateCamera();
		this.updateGrid();
		this.updatePiece();
		this.updateFlash();
		this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
	}
}
