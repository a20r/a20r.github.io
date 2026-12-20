//! Every GL object and the draw itself. Built at construction and rebuilt whole after a restored context.
//! No depth buffer: the scene is painted back to front and the horizon is cut per fragment.

use super::camera::{cap_bounds, tangent_basis, View, EARTH_RADIUS_KM, V3};
use super::mesh::{self, Chunk, Cull};
use super::palette as pal;
use super::shaders;
use super::simplify;
use reckoning_world::geodata::{self, edge};
use wasm_bindgen::prelude::*;
use web_sys::{WebGl2RenderingContext as Gl, WebGlBuffer, WebGlProgram, WebGlUniformLocation, WebGlVertexArrayObject};

pub const MAX_LEGS: usize = 5;
/// Triangles and lines are grouped into map cells of this size for culling.
const CELL_DEG: f64 = 10.0;
/// Flat triangles sag below the sphere, so edges longer than this are split.
const MAX_EDGE_DEG: f32 = 5.0;
const GRATICULE_SEG_DEG: f64 = 2.0;
const CROSS_SEG_DEG: f64 = 1.0;
const ARC_SEGMENTS: u32 = 128;
const CROSS_SEGMENTS: u32 = (540.0 / CROSS_SEG_DEG) as u32;
const SEGMENT_BYTES: i32 = 24;
/// Levels of detail as (tolerance in degrees of arc, largest globe radius in device pixels it is used for).
/// Each tolerance is under a pixel at its largest radius, so the coast is as fine as the screen can show.
const LEVELS: [(f64, f32); 3] = [(0.1, 450.0), (0.03, 1500.0), (0.0, f32::INFINITY)];
/// Visible ranges this close together are drawn as one, which trades a few hidden triangles for fewer draw calls.
const JOIN_INDICES: u32 = 1500;
const JOIN_SEGMENTS: u32 = 400;

/// What one leg looks like in this frame. Positions are unit vectors on the sphere.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LegState {
    pub guess: V3,
    pub target: V3,
    pub radius_km: f64,
    /// Drawn fraction of the arc from the guess end.
    pub arc: f32,
    pub target_shown: bool,
    pub target_scale: f32,
    /// Radius multiple and alpha of the landing ring, when it is running.
    pub ring: Option<(f32, f32)>,
    pub cross_alpha: f32,
}

pub struct FrameInput<'a> {
    pub view: View,
    pub dpr: f32,
    /// Drawing buffer size in device pixels.
    pub buffer: (u32, u32),
    pub legs: &'a [Option<LegState>; MAX_LEGS],
    pub areas: bool,
    pub cross: bool,
}

struct Prog {
    handle: WebGlProgram,
    uniforms: Vec<(&'static str, Option<WebGlUniformLocation>)>,
}

impl Prog {
    fn new(gl: &Gl, vert: &str, frag: &str, uniforms: &[&'static str]) -> Result<Prog, JsValue> {
        let handle = gl.create_program().ok_or("cannot create program")?;
        for (kind, src) in [(Gl::VERTEX_SHADER, vert), (Gl::FRAGMENT_SHADER, frag)] {
            let shader = gl.create_shader(kind).ok_or("cannot create shader")?;
            gl.shader_source(&shader, src);
            gl.compile_shader(&shader);
            if gl.get_shader_parameter(&shader, Gl::COMPILE_STATUS).as_bool() != Some(true) && !gl.is_context_lost() {
                return Err(gl.get_shader_info_log(&shader).unwrap_or_default().into());
            }
            gl.attach_shader(&handle, &shader);
        }
        gl.link_program(&handle);
        if gl.get_program_parameter(&handle, Gl::LINK_STATUS).as_bool() != Some(true) && !gl.is_context_lost() {
            return Err(gl.get_program_info_log(&handle).unwrap_or_default().into());
        }
        let uniforms = uniforms.iter().map(|&name| (name, gl.get_uniform_location(&handle, name))).collect();
        Ok(Prog { handle, uniforms })
    }

    /// Looks a uniform up by name. The lists are a dozen entries long, so a scan is cheaper than a map.
    fn loc(&self, name: &str) -> Option<&WebGlUniformLocation> {
        self.uniforms.iter().find(|u| u.0 == name).and_then(|u| u.1.as_ref())
    }
}

/// Line instances in one buffer, sorted into map cells.
struct LineSet {
    vao: WebGlVertexArrayObject,
    buffer: WebGlBuffer,
    chunks: Vec<Chunk>,
}

/// Camera-dependent values shared by every program in a frame.
struct Space {
    view: [f32; 9],
    globe: [f32; 4],
    px: [f32; 2],
    dpr: f32,
}

/// The map at one level of detail.
struct Detail {
    max_radius: f32,
    land: WebGlVertexArrayObject,
    land_chunks: Vec<Chunk>,
    lake_chunks: Vec<Chunk>,
    borders: LineSet,
    coast: LineSet,
    lake_shores: LineSet,
}

pub struct Renderer {
    fill: Prog,
    ocean: Prog,
    line: Prog,
    area: Prog,
    marker: Prog,
    quad: WebGlVertexArrayObject,
    details: Vec<Detail>,
    graticule_converging: LineSet,
    graticule: LineSet,
    graticule_major: LineSet,
    /// Arc and cross-line instances for every leg, rewritten only when a leg changes.
    legs: LineSet,
    loaded: [Option<(V3, V3)>; MAX_LEGS],
    ranges: Vec<(u32, u32)>,
    floats: Vec<f32>,
    bytes: Vec<u8>,
}

fn le_bytes_f32(values: &[f32], out: &mut Vec<u8>) {
    out.clear();
    out.reserve(values.len() * 4);
    for v in values {
        out.extend_from_slice(&v.to_le_bytes());
    }
}

fn le_bytes_u32(values: &[u32], out: &mut Vec<u8>) {
    out.clear();
    out.reserve(values.len() * 4);
    for v in values {
        out.extend_from_slice(&v.to_le_bytes());
    }
}

fn buffer(gl: &Gl, target: u32, bytes: &[u8], usage: u32) -> Result<WebGlBuffer, JsValue> {
    let buf = gl.create_buffer().ok_or("cannot create buffer")?;
    gl.bind_buffer(target, Some(&buf));
    gl.buffer_data_with_u8_array(target, bytes, usage);
    Ok(buf)
}

fn vertex_array(gl: &Gl) -> Result<WebGlVertexArrayObject, JsValue> {
    let vao = gl.create_vertex_array().ok_or("cannot create vertex array")?;
    gl.bind_vertex_array(Some(&vao));
    Ok(vao)
}

impl LineSet {
    /// `corners` is the shared quad strip. The two instance attributes are pointed at a range before each draw.
    fn new(gl: &Gl, corners: &WebGlBuffer, bytes: &[u8], usage: u32, chunks: Vec<Chunk>) -> Result<LineSet, JsValue> {
        let vao = vertex_array(gl)?;
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(corners));
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, 2, Gl::FLOAT, false, 0, 0);
        let buffer = buffer(gl, Gl::ARRAY_BUFFER, bytes, usage)?;
        for index in [1, 2] {
            gl.enable_vertex_attrib_array(index);
            gl.vertex_attrib_divisor(index, 1);
        }
        Ok(LineSet { vao, buffer, chunks })
    }

    fn bind(&self, gl: &Gl) {
        gl.bind_vertex_array(Some(&self.vao));
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.buffer));
    }

    /// Draws `count` instances starting at `first`. WebGL2 has no base instance, so the pointers move instead.
    fn draw(&self, gl: &Gl, first: u32, count: u32) -> u32 {
        let offset = first as i32 * SEGMENT_BYTES;
        gl.vertex_attrib_pointer_with_i32(1, 3, Gl::FLOAT, false, SEGMENT_BYTES, offset);
        gl.vertex_attrib_pointer_with_i32(2, 3, Gl::FLOAT, false, SEGMENT_BYTES, offset + 12);
        gl.draw_arrays_instanced(Gl::TRIANGLE_STRIP, 0, 4, count as i32);
        count * 2
    }
}

impl Detail {
    fn new(
        gl: &Gl,
        world: &geodata::World,
        max_radius: f32,
        corners: &WebGlBuffer,
        bytes: &mut Vec<u8>,
    ) -> Result<Detail, JsValue> {
        // Countries first, then lakes, in one index buffer. Each part is sorted into map cells.
        let mesh = mesh::build_land(world, MAX_EDGE_DEG);
        let (lake_first, lake_count) = match mesh.lake_range {
            (_, 0) => (mesh.indices.len(), 0),
            (first, count) => (first as usize, count as usize),
        };
        let (mut indices, land_chunks) = mesh::bucket_triangles(&mesh.positions, &mesh.indices[..lake_first], CELL_DEG);
        let lakes = &mesh.indices[lake_first..lake_first + lake_count];
        let (lake_indices, mut lake_chunks) = mesh::bucket_triangles(&mesh.positions, lakes, CELL_DEG);
        for chunk in &mut lake_chunks {
            chunk.first += indices.len() as u32;
        }
        indices.extend_from_slice(&lake_indices);
        let land = vertex_array(gl)?;
        le_bytes_f32(&mesh.positions, bytes);
        buffer(gl, Gl::ARRAY_BUFFER, bytes, Gl::STATIC_DRAW)?;
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, 3, Gl::FLOAT, false, 0, 0);
        le_bytes_u32(&indices, bytes);
        buffer(gl, Gl::ELEMENT_ARRAY_BUFFER, bytes, Gl::STATIC_DRAW)?;
        gl.bind_vertex_array(None);

        let mut line_set = |segments: &[f32]| -> Result<LineSet, JsValue> {
            let (sorted, chunks) = mesh::bucket_segments(segments, CELL_DEG);
            le_bytes_f32(&sorted, bytes);
            LineSet::new(gl, corners, bytes, Gl::STATIC_DRAW, chunks)
        };
        let borders = line_set(&mesh::build_lines(world, edge::BORDER, MAX_EDGE_DEG))?;
        let coast = line_set(&mesh::build_lines(world, edge::COAST, MAX_EDGE_DEG))?;
        let lake_shores = line_set(&mesh::build_lines(world, edge::LAKE, MAX_EDGE_DEG))?;
        Ok(Detail { max_radius, land, land_chunks, lake_chunks, borders, coast, lake_shores })
    }
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn f3(v: V3) -> [f32; 3] {
    v.map(|x| x as f32)
}

impl Renderer {
    pub fn new(gl: &Gl, world: &geodata::World) -> Result<Renderer, JsValue> {
        let surface = ["uGlobe", "uShade", "uLimb", "uRim", "uRimHalf"];
        let fill = Prog::new(
            gl,
            shaders::FILL_VERT,
            &shaders::fill_frag(),
            &[&surface[..], &["uView", "uPx", "uColor"]].concat(),
        )?;
        let ocean = Prog::new(
            gl,
            shaders::RECT_VERT,
            &shaders::ocean_frag(),
            &[&surface[..], &["uRect", "uPx", "uColor", "uHalo", "uHaloReach"]].concat(),
        )?;
        let line = Prog::new(
            gl,
            shaders::LINE_VERT,
            shaders::LINE_FRAG,
            &["uView", "uGlobe", "uPx", "uHalf", "uPole", "uColor", "uFade", "uCut"],
        )?;
        let area = Prog::new(
            gl,
            shaders::RECT_VERT,
            shaders::AREA_FRAG,
            &[
                "uRect", "uPx", "uGlobe", "uCentre", "uE1", "uE2", "uChord", "uFill", "uLine", "uCasing", "uDash",
                "uHalf", "uFade",
            ],
        )?;
        let marker = Prog::new(
            gl,
            shaders::MARKER_VERT,
            shaders::MARKER_FRAG,
            &["uMarker", "uPx", "uKind", "uUnit", "uAlpha", "uDims", "uInk", "uPaper", "uSignal"],
        )?;

        let mut bytes = Vec::new();
        let quad = vertex_array(gl)?;
        le_bytes_f32(&[0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0], &mut bytes);
        buffer(gl, Gl::ARRAY_BUFFER, &bytes, Gl::STATIC_DRAW)?;
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, 2, Gl::FLOAT, false, 0, 0);

        le_bytes_f32(&[0.0, -1.0, 0.0, 1.0, 1.0, -1.0, 1.0, 1.0], &mut bytes);
        gl.bind_vertex_array(None);
        let corners = buffer(gl, Gl::ARRAY_BUFFER, &bytes, Gl::STATIC_DRAW)?;
        let mut details = Vec::new();
        for (tolerance, max_radius) in LEVELS {
            let coarse;
            let level = if tolerance > 0.0 {
                coarse = simplify::simplify(world, tolerance);
                &coarse
            } else {
                world
            };
            details.push(Detail::new(gl, level, max_radius, &corners, &mut bytes)?);
        }
        let mut line_set = |segments: &[f32]| -> Result<LineSet, JsValue> {
            let (sorted, chunks) = mesh::bucket_segments(segments, CELL_DEG);
            le_bytes_f32(&sorted, &mut bytes);
            LineSet::new(gl, &corners, &bytes, Gl::STATIC_DRAW, chunks)
        };
        let lines = mesh::graticule(pal::GRATICULE_STEP_DEG, GRATICULE_SEG_DEG);
        let graticule_converging = line_set(&lines.converging)?;
        let graticule = line_set(&lines.steady)?;
        let graticule_major = line_set(&lines.major)?;
        let per_leg = (ARC_SEGMENTS + CROSS_SEGMENTS) as usize * SEGMENT_BYTES as usize;
        bytes.clear();
        bytes.resize(per_leg * MAX_LEGS, 0);
        let legs = LineSet::new(gl, &corners, &bytes, Gl::DYNAMIC_DRAW, Vec::new())?;
        gl.bind_vertex_array(None);

        Ok(Renderer {
            fill,
            ocean,
            line,
            area,
            marker,
            quad,
            details,
            graticule_converging,
            graticule,
            graticule_major,
            legs,
            loaded: [None; MAX_LEGS],
            ranges: Vec::new(),
            floats: Vec::new(),
            bytes: Vec::new(),
        })
    }

    /// Draws the whole scene and returns the number of triangles submitted.
    pub fn draw(&mut self, gl: &Gl, f: &FrameInput) -> u32 {
        let (w, h) = (f.buffer.0 as f32, f.buffer.1 as f32);
        let (centre, radius) = (f.view.centre(), f.view.radius());
        let basis = f.view.basis();
        let (e, n, fwd) = (f3(basis[0]), f3(basis[1]), f3(basis[2]));
        let globe = [centre[0] as f32 * f.dpr, h - centre[1] as f32 * f.dpr, radius as f32 * f.dpr, 0.0];
        let space = Space {
            // Column-major, so that the rows are the view axes.
            view: [e[0], n[0], fwd[0], e[1], n[1], fwd[1], e[2], n[2], fwd[2]],
            globe,
            px: [2.0 / w, 2.0 / h],
            dpr: f.dpr,
        };
        let cull = Cull {
            east: e,
            north: n,
            forward: fwd,
            rect: [-globe[0] / globe[2], (w - globe[0]) / globe[2], -globe[1] / globe[2], (h - globe[1]) / globe[2]],
        };
        let mut triangles = 0;

        gl.viewport(0, 0, f.buffer.0 as i32, f.buffer.1 as i32);
        gl.disable(Gl::DEPTH_TEST);
        gl.disable(Gl::CULL_FACE);
        gl.enable(Gl::BLEND);
        gl.blend_func(Gl::ONE, Gl::ONE_MINUS_SRC_ALPHA);
        gl.clear_color(pal::SPACE[0], pal::SPACE[1], pal::SPACE[2], 1.0);
        gl.clear(Gl::COLOR_BUFFER_BIT);

        // Ocean disc with limb shade, rim and halo.
        let p = &self.ocean;
        gl.use_program(Some(&p.handle));
        self.surface_uniforms(gl, p, &space);
        let reach = globe[2] * pal::HALO_REACH + 2.0;
        gl.uniform4f(p.loc("uRect"), globe[0] - reach, globe[1] - reach, globe[0] + reach, globe[1] + reach);
        gl.uniform2f(p.loc("uPx"), space.px[0], space.px[1]);
        gl.uniform3f(p.loc("uColor"), pal::OCEAN[0], pal::OCEAN[1], pal::OCEAN[2]);
        gl.uniform4f(p.loc("uHalo"), pal::HALO[0], pal::HALO[1], pal::HALO[2], pal::HALO[3]);
        gl.uniform1f(p.loc("uHaloReach"), pal::HALO_REACH);
        gl.bind_vertex_array(Some(&self.quad));
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
        triangles += 2;

        // Land, then lakes in the ocean colour. Back faces are the far side of the globe.
        let detail =
            self.details.iter().find(|d| globe[2] <= d.max_radius).unwrap_or(&self.details[self.details.len() - 1]);
        let p = &self.fill;
        gl.use_program(Some(&p.handle));
        self.surface_uniforms(gl, p, &space);
        gl.uniform_matrix3fv_with_f32_array(p.loc("uView"), false, &space.view);
        gl.uniform2f(p.loc("uPx"), space.px[0], space.px[1]);
        gl.bind_vertex_array(Some(&detail.land));
        gl.enable(Gl::CULL_FACE);
        for (chunks, colour) in [(&detail.land_chunks, pal::LAND), (&detail.lake_chunks, pal::OCEAN)] {
            gl.uniform3f(p.loc("uColor"), colour[0], colour[1], colour[2]);
            mesh::visible_ranges(chunks, &cull, JOIN_INDICES, &mut self.ranges);
            for &(first, count) in &self.ranges {
                gl.draw_elements_with_i32(Gl::TRIANGLES, count as i32, Gl::UNSIGNED_INT, first as i32 * 4);
                triangles += count / 3;
            }
        }
        gl.disable(Gl::CULL_FACE);

        // Map lines.
        let p = &self.line;
        gl.use_program(Some(&p.handle));
        gl.uniform_matrix3fv_with_f32_array(p.loc("uView"), false, &space.view);
        gl.uniform4fv_with_f32_array(p.loc("uGlobe"), &space.globe);
        gl.uniform2f(p.loc("uPx"), space.px[0], space.px[1]);
        gl.uniform2f(p.loc("uFade"), pal::LINE_FADE[0], pal::LINE_FADE[1]);
        gl.uniform1f(p.loc("uCut"), 1e9);
        let gap = globe[2] / space.dpr * (pal::GRATICULE_STEP_DEG as f32).to_radians();
        let sets = [
            (&detail.borders, pal::BORDER, pal::BORDER_WIDTH, 0.0),
            (&detail.lake_shores, pal::LAKE_SHORE, pal::COAST_WIDTH, 0.0),
            (&detail.coast, pal::COAST, pal::COAST_WIDTH, 0.0),
            (&self.graticule_converging, pal::GRATICULE, pal::GRATICULE_WIDTH, gap),
            (&self.graticule, pal::GRATICULE, pal::GRATICULE_WIDTH, 0.0),
            (&self.graticule_major, pal::GRATICULE_MAJOR, pal::GRATICULE_MAJOR_WIDTH, 0.0),
        ];
        for (set, colour, width, pole) in sets {
            gl.uniform4fv_with_f32_array(p.loc("uColor"), &colour);
            gl.uniform1f(p.loc("uHalf"), width * space.dpr / 2.0);
            gl.uniform1f(p.loc("uPole"), pole);
            set.bind(gl);
            mesh::visible_ranges(&set.chunks, &cull, JOIN_SEGMENTS, &mut self.ranges);
            for &(first, count) in &self.ranges {
                triangles += set.draw(gl, first, count);
            }
        }

        triangles += self.draw_areas(gl, f, &space);
        self.upload_legs(gl, f);
        triangles += self.draw_leg_lines(gl, f, &space);
        triangles += self.draw_markers(gl, f, &space);
        gl.bind_vertex_array(None);
        triangles
    }

    fn surface_uniforms(&self, gl: &Gl, p: &Prog, space: &Space) {
        gl.uniform4fv_with_f32_array(p.loc("uGlobe"), &space.globe);
        gl.uniform3f(p.loc("uShade"), pal::LIMB_SHADE[0], pal::LIMB_SHADE[1], pal::LIMB_SHADE[2]);
        gl.uniform3f(p.loc("uLimb"), pal::LIMB_START, pal::LIMB_STRENGTH, pal::LIMB_POWER);
        gl.uniform4fv_with_f32_array(p.loc("uRim"), &pal::RIM);
        gl.uniform1f(p.loc("uRimHalf"), pal::RIM_WIDTH * space.dpr / 2.0);
    }

    /// One rectangle per guess area, covering only the circle's bounds on screen.
    fn draw_areas(&mut self, gl: &Gl, f: &FrameInput, space: &Space) -> u32 {
        if !f.areas {
            return 0;
        }
        let p = &self.area;
        let mut triangles = 0;
        let mut bound = false;
        for leg in f.legs.iter().flatten() {
            let a = (leg.radius_km / EARTH_RADIUS_KM).clamp(0.0, std::f64::consts::FRAC_PI_2);
            let on_screen = f.view.radius() * a.sin();
            let c = f.view.to_view(leg.guess);
            if on_screen < pal::AREA_MIN_RADIUS as f64 || c[2] < -a.sin() {
                continue;
            }
            if !bound {
                bound = true;
                gl.use_program(Some(&p.handle));
                gl.bind_vertex_array(Some(&self.quad));
                gl.uniform2f(p.loc("uPx"), space.px[0], space.px[1]);
                gl.uniform4fv_with_f32_array(p.loc("uGlobe"), &space.globe);
                gl.uniform4fv_with_f32_array(p.loc("uLine"), &pal::AREA_LINE);
                gl.uniform4fv_with_f32_array(p.loc("uCasing"), &pal::AREA_CASING);
                let half = space.dpr / 2.0;
                gl.uniform2f(p.loc("uHalf"), pal::AREA_LINE_WIDTH * half, pal::AREA_CASING_WIDTH * half);
                gl.uniform2f(p.loc("uFade"), pal::OVERLAY_FADE[0], pal::OVERLAY_FADE[1]);
            }
            let b = cap_bounds(c, a);
            let (g, pad) = (space.globe, pal::AREA_CASING_WIDTH * space.dpr + 2.0);
            let at = |v: f64, origin: f32, sign: f32| origin + v as f32 * g[2] + sign * pad;
            gl.uniform4f(
                p.loc("uRect"),
                at(b[0], g[0], -1.0),
                at(b[2], g[1], -1.0),
                at(b[1], g[0], 1.0),
                at(b[3], g[1], 1.0),
            );
            let (e1, e2) = tangent_basis(leg.guess);
            let (c, e1, e2) = (f3(c), f3(f.view.to_view(e1)), f3(f.view.to_view(e2)));
            gl.uniform3f(p.loc("uCentre"), c[0], c[1], c[2]);
            gl.uniform3f(p.loc("uE1"), e1[0], e1[1], e1[2]);
            gl.uniform3f(p.loc("uE2"), e2[0], e2[1], e2[2]);
            gl.uniform1f(p.loc("uChord"), (2.0 * (a / 2.0).sin()) as f32);
            let [lo, hi] = pal::AREA_FADE_KM;
            let wide = ((leg.radius_km - lo) / (hi - lo)).clamp(0.0, 1.0) as f32;
            let alpha = pal::AREA_FILL_ALPHA + (pal::AREA_FILL_ALPHA_WIDE - pal::AREA_FILL_ALPHA) * wide;
            gl.uniform4f(p.loc("uFill"), pal::AREA_FILL[0], pal::AREA_FILL[1], pal::AREA_FILL[2], alpha);
            // Dashes are counted round the outline so that they close without a short one.
            let around = 2.0 * std::f32::consts::PI * on_screen as f32;
            let dashes = (around / pal::AREA_DASH_PERIOD).round().max(pal::AREA_MIN_DASHES);
            gl.uniform3f(p.loc("uDash"), dashes, pal::AREA_DASH_ON, around * space.dpr / dashes);
            gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
            triangles += 2;
        }
        triangles
    }

    /// Rewrites the arc and cross-line instances of legs whose end points changed since the last draw.
    fn upload_legs(&mut self, gl: &Gl, f: &FrameInput) {
        for (i, leg) in f.legs.iter().enumerate() {
            let ends = leg.map(|l| (l.guess, l.target));
            if ends.is_none() || ends == self.loaded[i] {
                continue;
            }
            let (guess, target) = ends.unwrap();
            self.floats.clear();
            mesh::arc(guess, target, ARC_SEGMENTS, &mut self.floats);
            let (lat, lon) = super::camera::lat_lon(target);
            mesh::cross_lines(lat, lon, CROSS_SEG_DEG, &mut self.floats);
            le_bytes_f32(&self.floats, &mut self.bytes);
            gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.legs.buffer));
            let offset = (i as u32 * (ARC_SEGMENTS + CROSS_SEGMENTS)) as i32 * SEGMENT_BYTES;
            gl.buffer_sub_data_with_i32_and_u8_array(Gl::ARRAY_BUFFER, offset, &self.bytes);
            self.loaded[i] = ends;
        }
    }

    /// Target cross-lines, then each arc as an ink casing under a paper core.
    fn draw_leg_lines(&mut self, gl: &Gl, f: &FrameInput, space: &Space) -> u32 {
        let any = f.legs.iter().flatten().any(|l| l.arc > 0.0 || (f.cross && l.target_shown));
        if !any {
            return 0;
        }
        let p = &self.line;
        let mut triangles = 0;
        gl.use_program(Some(&p.handle));
        gl.uniform2f(p.loc("uFade"), pal::OVERLAY_FADE[0], pal::OVERLAY_FADE[1]);
        self.legs.bind(gl);
        let per_leg = ARC_SEGMENTS + CROSS_SEGMENTS;
        for (i, leg) in f.legs.iter().enumerate() {
            let Some(leg) = leg else { continue };
            if f.cross && leg.target_shown && leg.cross_alpha > 0.0 {
                let c = pal::CROSS;
                gl.uniform4f(p.loc("uColor"), c[0], c[1], c[2], c[3] * leg.cross_alpha);
                gl.uniform1f(p.loc("uHalf"), pal::CROSS_WIDTH * space.dpr / 2.0);
                gl.uniform1f(p.loc("uCut"), 1e9);
                triangles += self.legs.draw(gl, i as u32 * per_leg + ARC_SEGMENTS, CROSS_SEGMENTS);
            }
        }
        for (i, leg) in f.legs.iter().enumerate() {
            let Some(leg) = leg else { continue };
            if leg.arc <= 0.0 {
                continue;
            }
            let cut = leg.arc.min(1.0) * ARC_SEGMENTS as f32;
            let count = (cut.ceil() as u32).clamp(1, ARC_SEGMENTS);
            gl.uniform1f(p.loc("uCut"), cut);
            for (colour, width) in [(pal::ARC_CASING, pal::ARC_CASING_WIDTH), (pal::ARC_CORE, pal::ARC_CORE_WIDTH)] {
                gl.uniform4fv_with_f32_array(p.loc("uColor"), &colour);
                gl.uniform1f(p.loc("uHalf"), width * space.dpr / 2.0);
                triangles += self.legs.draw(gl, i as u32 * per_leg, count);
            }
        }
        triangles
    }

    /// Guess markers, then landing rings, then target markers, so the truth is always on top.
    fn draw_markers(&mut self, gl: &Gl, f: &FrameInput, space: &Space) -> u32 {
        if f.legs.iter().all(|l| l.is_none()) {
            return 0;
        }
        let p = &self.marker;
        let mut triangles = 0;
        gl.use_program(Some(&p.handle));
        gl.bind_vertex_array(Some(&self.quad));
        gl.uniform2f(p.loc("uPx"), space.px[0], space.px[1]);
        gl.uniform3f(p.loc("uInk"), pal::INK[0], pal::INK[1], pal::INK[2]);
        gl.uniform3f(p.loc("uPaper"), pal::PAPER[0], pal::PAPER[1], pal::PAPER[2]);
        gl.uniform3f(p.loc("uSignal"), pal::SIGNAL[0], pal::SIGNAL[1], pal::SIGNAL[2]);
        let mut put = |kind: i32, at: V3, dims: [f32; 4], reach: f32, scale: f32, alpha: f32| {
            let v = f.view.to_view(at);
            let alpha = alpha * smoothstep(pal::MARKER_FADE[0], pal::MARKER_FADE[1], v[2] as f32);
            if alpha <= 0.0 {
                return;
            }
            let g = space.globe;
            let unit = space.dpr * scale;
            gl.uniform3f(p.loc("uMarker"), g[0] + v[0] as f32 * g[2], g[1] + v[1] as f32 * g[2], reach * unit + 2.0);
            gl.uniform1i(p.loc("uKind"), kind);
            gl.uniform1f(p.loc("uUnit"), unit);
            gl.uniform1f(p.loc("uAlpha"), alpha);
            gl.uniform4fv_with_f32_array(p.loc("uDims"), &dims);
            gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
            triangles += 2;
        };
        let guess = [pal::GUESS_DISC, pal::GUESS_RING, pal::GUESS_RING_STROKE / 2.0, pal::GUESS_DOT];
        let target = [pal::TARGET_INK, pal::TARGET_PAPER, pal::TARGET_SIGNAL, pal::TARGET_DOT];
        for leg in f.legs.iter().flatten() {
            put(0, leg.guess, guess, pal::GUESS_DISC, 1.0, 1.0);
        }
        for leg in f.legs.iter().flatten().filter(|l| l.target_shown) {
            if let Some((grow, alpha)) = leg.ring {
                let ring = [pal::TARGET_INK * grow, pal::TARGET_RING_WIDTH / 2.0, 0.0, 0.0];
                put(2, leg.target, ring, ring[0] + ring[1], 1.0, alpha);
            }
        }
        for leg in f.legs.iter().flatten().filter(|l| l.target_shown) {
            put(1, leg.target, target, pal::TARGET_INK, leg.target_scale, 1.0);
        }
        triangles
    }
}
