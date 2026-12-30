import { Color3, Color4 } from '@babylonjs/core/Maths/math.color'
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Engine } from '@babylonjs/core/Engines/engine'
import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine'
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight'
import { Effect } from '@babylonjs/core/Materials/effect'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial'
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder'
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder'
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder'
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import '@babylonjs/core/Meshes/thinInstanceMesh'
import { Scene } from '@babylonjs/core/scene'
import coordinates from '../a9.json'
import { cars, CHUNK, clamp, DISTANCE, medianOpening, noise, trafficNear, type Driver, type Race } from '../race'

const palette = ['#56704b', '#394d3a', '#435a41']
function terrain(s: number) {
  return 2.9 * Math.sin(s / 231) + 10 * Math.sin(s / 1250)
}

function center(s: number) {
  const index = clamp(Math.floor(s / 10), 0, coordinates.length - 2)
  const t = s / 10 - index
  const a = coordinates[index]
  const b = coordinates[index + 1]
  const before = coordinates[index - 1] ?? a.map((value, axis) => 2 * value - b[axis])
  const after = coordinates[index + 2] ?? b.map((value, axis) => 2 * value - a[axis])
  const axes = a.map((value, axis) => {
    const delta = b[axis] - value
    if (t < 0 || t > 1) return value + delta * t
    const entering = (b[axis] - before[axis]) * 0.5
    const leaving = (after[axis] - value) * 0.5
    return value + t * (entering + t * (3 * delta - 2 * entering - leaving + t * (entering + leaving - 2 * delta)))
  })
  return new Vector3(axes[0], terrain(s), axes[1])
}

function frame(s: number) {
  const forward = center(s + 6).subtract(center(s - 6))
  forward.y = 0
  forward.normalize()
  return { point: center(s), right: new Vector3(forward.z, 0, -forward.x), yaw: Math.atan2(forward.x, forward.z) }
}

function position(s: number, x: number, y = 0) {
  const { point, right } = frame(s)
  return point.addInPlace(right.scaleInPlace(x)).addInPlaceFromFloats(0, y, 0)
}

function material(scene: Scene, name: string, color: string, glow = 0, shine = 0.08) {
  const mat = new StandardMaterial(name, scene)
  mat.diffuseColor = Color3.FromHexString(color)
  mat.specularColor = new Color3(shine, shine, shine)
  if (glow) mat.emissiveColor = mat.diffuseColor.scale(glow)
  return mat
}

function sky(scene: Scene) {
  Effect.ShadersStore.unlimitedSkyVertexShader = `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec3 direction;
    void main(){direction=position; gl_Position=worldViewProjection*vec4(position,1.);}
  `
  Effect.ShadersStore.unlimitedSkyFragmentShader = `
    precision highp float;
    varying vec3 direction;
    uniform vec3 sundir;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    void main(){
      vec3 d=normalize(direction);
      float height=max(d.y,0.);
      vec3 col=mix(vec3(.77,.57,.42),vec3(.22,.32,.44),pow(smoothstep(-.04,.65,height),.65));
      float sun=max(0.,dot(d,sundir));
      col+=vec3(.34,.18,.054)*pow(sun,20.)+vec3(.95,.62,.26)*smoothstep(.99957,.99978,sun);
      vec2 p=d.xz/(height+.20)*vec2(5.,11.);
      float n=noise(p)+.38*noise(p*2.2)+.14*noise(p*5.);
      float cloud=smoothstep(.82,1.12,n)*smoothstep(.03,.16,height);
      col=mix(col,vec3(.87,.70,.56)+vec3(.13,.08,.03)*pow(sun,7.),cloud*.42);
      gl_FragColor=vec4(col,1.);
    }
  `
  const dome = CreateSphere('sky', { diameter: 1900, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene)
  const mat = new ShaderMaterial('sunset', scene, 'unlimitedSky', {
    attributes: ['position'], uniforms: ['worldViewProjection', 'sundir'],
  })
  mat.setVector3('sundir', new Vector3(-0.8, 0.125, 0.75).normalize())
  mat.disableDepthWrite = true
  dome.material = mat
  dome.infiniteDistance = true
  dome.renderingGroupId = 0
  dome.alphaIndex = 0
  return dome
}

export async function createWorld(canvas: HTMLCanvasElement) {
  let engine: Engine | WebGPUEngine
  if (await WebGPUEngine.IsSupportedAsync) {
    const gpu = new WebGPUEngine(canvas, { antialias: true, enableAllFeatures: false })
    try {
      await gpu.initAsync()
      engine = gpu
    } catch {
      gpu.dispose()
      engine = new Engine(canvas, true)
    }
  } else engine = new Engine(canvas, true)
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.6))
  const scene = new Scene(engine)
  scene.clearColor = new Color4(0.65, 0.53, 0.46, 1)
  scene.fogMode = Scene.FOGMODE_EXP2
  scene.fogDensity = 0.00235
  scene.fogColor = new Color3(0.62, 0.53, 0.46)
  sky(scene)
  const camera = new FreeCamera('follow', Vector3.Zero(), scene)
  camera.minZ = 0.12
  camera.maxZ = 1200
  const hemispheric = new HemisphericLight('ambient', new Vector3(0.2, 1, 0), scene)
  hemispheric.intensity = 0.75
  hemispheric.groundColor = new Color3(0.35, 0.37, 0.48)
  const sun = new DirectionalLight('sun', new Vector3(0.65, -0.5, -0.6).normalize(), scene)
  sun.diffuse = new Color3(1, 0.80, 0.65)
  sun.intensity = 1.08

  const asphalt = material(scene, 'asphalt', '#404448')
  const asphaltTexture = new DynamicTexture('aggregate', 128, scene, true)
  asphaltTexture.wrapU = Texture.WRAP_ADDRESSMODE
  asphaltTexture.wrapV = Texture.WRAP_ADDRESSMODE
  asphaltTexture.anisotropicFilteringLevel = 8
  const ctx = asphaltTexture.getContext()
  const pixels = new ImageData(128, 128)
  for (let i = 0; i < 128 * 128; i++) {
    const tone = 179 + noise(i) * 57
    pixels.data.set([tone, tone, tone, 255], i * 4)
  }
  ctx.putImageData(pixels, 0, 0)
  asphaltTexture.update()
  asphalt.diffuseTexture = asphaltTexture
  const grass = material(scene, 'grass', '#485440')
  const landscape = CreateBox('distant meadow', { width: 1700, height: 0.2, depth: 1700 }, scene)
  landscape.material = grass
  const verge = material(scene, 'verge', '#525945')
  const paint = material(scene, 'marking', '#d9d5be', 0.14)
  const steel = material(scene, 'galvanized steel', '#687277', 0.06)
  const black = material(scene, 'rubber', '#15191c')
  const glass = material(scene, 'glass', '#222a32', 0.11, 0.48)
  const metal = material(scene, 'alloy', '#929693', 0.04, 0.5)
  const rear = material(scene, 'tail lamps', '#ff5d39', 0.75)
  const head = material(scene, 'headlamps', '#f9eed7', 0.70)
  const shadow = material(scene, 'shadow', '#0b0d0e')
  shadow.alpha = 0.45
  const colors = cars.map(car => material(scene, car.name, car.color, 0.02, 0.64))
  const blue = material(scene, 'sign board', '#114784', 0.18)
  const signWhite = material(scene, 'sign text', '#eeeeea', 0.55)

  function box(parent: TransformNode, name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial) {
    const mesh = CreateBox(name, { width: w, height: h, depth: d }, scene)
    mesh.parent = parent
    mesh.position.set(x, y, z)
    mesh.material = mat
    return mesh
  }

  function profile(parent: TransformNode, name: string, shape: number[][], mat: StandardMaterial) {
    const positions = shape.flatMap(([z, low, high, width]) => [
      -width, low, z, width, low, z, width, high, z, -width, high, z,
    ])
    const indices = [0, 2, 1, 0, 3, 2]
    for (let ring = 0; ring < shape.length - 1; ring++) {
      for (let side = 0; side < 4; side++) {
        const a = ring * 4 + side
        const b = ring * 4 + (side + 1) % 4
        indices.push(a, b, a + 4, b, b + 4, a + 4)
      }
    }
    const end = (shape.length - 1) * 4
    indices.push(end, end + 1, end + 2, end, end + 2, end + 3)
    for (let i = 0; i < indices.length; i += 3) {
      const second = indices[i + 1]
      indices[i + 1] = indices[i + 2]
      indices[i + 2] = second
    }
    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    const mesh = new Mesh(name, scene)
    const data = new VertexData()
    Object.assign(data, { positions, indices, normals })
    data.applyToMesh(mesh)
    mesh.convertToFlatShadedMesh()
    mesh.parent = parent
    mesh.material = mat
    return mesh
  }

  function carModel(index: number, truck: boolean) {
    const parent = new TransformNode('vehicle', scene)
    const mat = colors[index]
    const length = truck ? 8.9 : 4.5
    const width = truck ? 2.37 : 1.91
    const footprint = CreateDisc('contact shadow', { radius: 1, tessellation: 16 }, scene)
    footprint.parent = parent
    footprint.rotation.x = Math.PI / 2
    footprint.position.y = 0.028
    footprint.scaling.set(width * 0.65, length * 0.57, 1)
    footprint.material = shadow
    if (truck) {
      box(parent, 'trailer', 2.35, 2.8, 6.5, 0, 1.92, -0.9, colors[2])
      box(parent, 'cab', 2.28, 2.7, 1.6, 0, 1.8, 3.2, mat)
      box(parent, 'windscreen', 2.12, 0.62, 0.04, 0, 2.5, 4.02, glass)
    } else {
      profile(parent, 'body', [
        [-2.28, 0.30, 0.79, 0.78], [-1.96, 0.22, 0.91, 0.95],
        [-0.95, 0.21, 0.95, 0.97], [0.85, 0.22, 0.88, 0.94],
        [1.87, 0.25, 0.73, 0.97], [2.23, 0.33, 0.59, 0.79],
      ], mat)
      const roof = [1.33, 1.53, 1.41, 1.28][index]
      const greenhouse = [-1.65, -0.81, 0.40, 1.15]
      profile(parent, 'glazing', [
        [greenhouse[0], 0.88, 0.92, 0.78], [greenhouse[1], 0.87, roof, 0.67],
        [greenhouse[2], 0.87, roof, 0.64], [greenhouse[3], 0.85, 0.88, 0.78],
      ], glass)
      box(parent, 'roof', 1.29, 0.04, 1.25, 0, roof + 0.01, -0.20, mat)
      box(parent, 'rear fascia', 1.54, 0.19, 0.08, 0, 0.44, -2.27, black)
      box(parent, 'plate', 0.31, 0.095, 0.10, 0, 0.50, -2.31, signWhite)
      if (index === 3) {
        box(parent, 'wing', 1.62, 0.065, 0.31, 0, 1.09, -2.01, black)
        for (const x of [-0.55, 0.55]) box(parent, 'upright', 0.045, 0.22, 0.06, x, 0.99, -2.01, black)
      }
      for (const x of [-1.0, 1.0]) box(parent, 'mirror', 0.21, 0.095, 0.18, x, 0.98, 0.72, mat)
    }
    for (const side of [-1, 1]) {
      for (const z of truck ? [-3.1, -2.1, 3.0] : [-1.42, 1.39]) {
        const wheel = CreateCylinder('wheel', { diameter: truck ? 0.89 : 0.65, height: 0.26, tessellation: 14 }, scene)
        wheel.parent = parent
        wheel.position.set(side * (width / 2 - 0.07), truck ? 0.44 : 0.33, z)
        wheel.rotation.z = Math.PI / 2
        wheel.material = black
        const rim = CreateCylinder('rim', { diameter: truck ? 0.54 : 0.45, height: 0.019, tessellation: 12 }, scene)
        rim.parent = wheel
        rim.position.y = side * -0.133
        rim.material = metal
      }
      box(parent, 'tail', truck ? 0.30 : 0.44, 0.085, 0.044, side * (truck ? 0.94 : 0.55), 0.69, truck ? -4.17 : -2.28, rear)
      box(parent, 'light', 0.43, 0.10, 0.052, side * 0.58, 0.57, truck ? 4.02 : 2.20, head)
    }
    const scratches: Mesh[] = []
    if (!truck) {
      const scuff = box(parent, 'rear scuff', 0.36, 0.035, 0.022, 0.38, 0.60, -2.296, black)
      scuff.rotation.z = 0.15
      scratches.push(scuff)
      for (const side of [-1, 1]) {
        const scrape = box(parent, 'door scuff', 0.022, 0.04, 1.36, side * 0.957, 0.55, -0.18, black)
        scrape.rotation.x = side * 0.066
        scratches.push(scrape)
      }
    }
    return { model: parent, scratches }
  }

  function batch(name: string, parent: TransformNode, ranges: number[][], mat: StandardMaterial, step = 5) {
    const positions: number[] = [], indices: number[] = [], uv: number[] = []
    for (const [from, to, left, right, low, high] of ranges) {
      const count = Math.max(1, Math.ceil((to - from) / step))
      for (let i = 0; i <= count; i++) {
        const s = from + (to - from) * i / count
        const index = positions.length / 3
        for (const [x, y] of [[left, low], [right, high]]) {
          const p = position(s, x, y)
          positions.push(p.x, p.y, p.z)
          uv.push(x / 6, s / 6)
        }
        if (i) indices.push(index - 2, index, index - 1, index - 1, index, index + 1)
      }
    }
    for (let i = 0; i < indices.length; i += 3) {
      const second = indices[i + 1]
      indices[i + 1] = indices[i + 2]
      indices[i + 2] = second
    }
    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    const mesh = new Mesh(name, scene)
    const data = new VertexData()
    Object.assign(data, { positions, indices, normals, uvs: uv })
    data.applyToMesh(mesh)
    mesh.parent = parent
    mesh.material = mat
    mat.backFaceCulling = false
  }

  const trees = palette.map((color, i) => {
    const layers = [0, 1, 2].map(layer => {
      const foliage = CreateCylinder('pine foliage', {
        diameterTop: 0, diameterBottom: 3.05 - layer * 0.65 - i * 0.14, height: 3.2 - layer * 0.42, tessellation: 7,
      }, scene)
      foliage.position.y = layer * 0.98 - 0.24
      foliage.rotation.y = layer * 0.37 + i
      return foliage
    })
    const trunk = CreateCylinder('trunk', { diameter: 0.23, height: 2.6, tessellation: 5 }, scene)
    trunk.position.y = -1.8
    const mesh = Mesh.MergeMeshes([trunk, ...layers], true)!
    mesh.material = material(scene, 'pine foliage', color)
    return mesh
  })
  const chunks = new Map<number, { node: TransformNode; trees: Matrix[][] }>()
  function roadChunk(index: number) {
    const lo = index * CHUNK, hi = lo + CHUNK
    const node = new TransformNode('road segment', scene)
    const strip = (x: number, w: number, y: number) => [lo, hi, x, x + w, y, y]
    batch('country', node, [
      [lo, hi, -36, -14, -2.9, -0.12], [lo, hi, 14, 36, -0.12, -2.9],
    ], grass)
    batch('verges', node, [strip(-15, 30, -0.055)], verge)
    const roads = [strip(-13.15, 12.15, 0), strip(1, 12.15, 0)]
    if (medianOpening(index)) roads.push(strip(-1, 2, 0))
    batch('carriageways', node, roads, asphalt)
    const marks: number[][] = []
    for (const edge of [-12.7, -1.58, 1.46, 12.58]) marks.push(strip(edge, 0.12, 0.019))
    for (const x of [-8.88, -5.23, 5.11, 8.76]) {
      for (let s = lo; s < hi; s += 15) marks.push([s, s + 5.6, x, x + 0.12, 0.019, 0.019])
    }
    batch('lane paint', node, marks, paint)
    const rails: number[][] = []
    const barriers = medianOpening(index) ? [-13.53, 13.43] : [-13.53, -0.56, 0.47, 13.43]
    for (const x of barriers) {
      rails.push([lo, hi, x, x + 0.08, 0.54, 0.75])
      for (let s = lo; s < hi; s += 9) rails.push([s, s + 0.14, x, x + 0.11, 0.04, 0.70])
    }
    batch('armco', node, rails, steel)
    const matrices: Matrix[][] = [[], [], []]
    for (let i = 0; i < 159; i++) {
      const seed = index * 177 + i + 500
      const s = lo + noise(seed) * CHUNK
      const side = i % 2 ? -1 : 1
      const x = side * (17 + noise(seed + 345) ** 1.55 * 134)
      const size = 0.60 + noise(seed + 4511) * 1.58
      const p = position(s, x, size * 2.86 - Math.min(2.7, Math.max(0, Math.abs(x) - 15) * 0.13))
      const rotation = Quaternion.RotationAxis(Vector3.Up(), noise(seed + 81) * 6.28)
      matrices[i % 3].push(Matrix.Compose(new Vector3(size, size, size), rotation, p))
    }
    if (index === 0 || index > 0 && index % 17 === 0 || index === Math.floor(DISTANCE / CHUNK)) {
      const s = index === 0 ? 86 : index === Math.floor(DISTANCE / CHUNK) ? DISTANCE : lo + 45
      const gate = new TransformNode('sign gantry', scene)
      gate.parent = node
      gate.position = position(s, 0)
      gate.rotation.y = frame(s).yaw
      for (const x of [0, 13.9]) box(gate, 'column', 0.28, 6.3, 0.35, x, 3.15, 0, steel)
      box(gate, 'crossbeam', 14.2, 0.36, 0.40, 7, 6.2, 0, steel)
      const panel = box(gate, 'direction sign', 7.2, 2.12, 0.15, 7, 5.7, -0.24, blue)
      const face = CreatePlane('direction lettering', { width: 7.15, height: 2.08 }, scene)
      face.parent = panel
      face.position.z = -0.083
      const texture = new DynamicTexture('sign lettering', { width: 1024, height: 300 }, scene, true)
      const ctx = texture.getContext()
      ctx.fillStyle = '#124782'
      ctx.fillRect(0, 0, 1024, 300)
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 7
      ctx.strokeRect(10, 10, 1004, 280)
      ctx.fillStyle = '#fff'
      ctx.font = 'bold 90px Arial'
      ctx.fillText(s > DISTANCE - 10 ? 'Nürnberg' : s < 6000 ? 'Ingolstadt · Nürnberg' : 'Nürnberg', 55, 135, 910)
      ctx.font = 'bold 69px Arial'
      ctx.fillText('A 9                 ↑       ↑', 62, 234)
      texture.update()
      const mat = material(scene, 'direction sign face', '#ffffff', 0.14)
      mat.diffuseTexture = texture
      face.material = mat
    }
    return { node, trees: matrices }
  }

  function loadRoad(s: number) {
    const current = Math.floor(s / CHUNK)
    let changed = false
    for (const [key, chunk] of chunks) {
      if (key < current - 2 || key > current + 4) {
        chunk.node.dispose(false, false)
        chunks.delete(key)
        changed = true
      }
    }
    for (let i = current - 2; i <= current + 4; i++) {
      if (chunks.has(i)) continue
      chunks.set(i, roadChunk(i))
      changed = true
    }
    if (changed) trees.forEach((mesh, index) => {
      const matrices = [...chunks.values()].flatMap(chunk => chunk.trees[index])
      const buffer = new Float32Array(matrices.length * 16)
      matrices.forEach((matrix, i) => matrix.copyToArray(buffer, i * 16))
      mesh.thinInstanceSetBuffer('matrix', buffer, 16)
    })
  }

  const cabin = new TransformNode('cabin interior', scene)
  const dash = box(cabin, 'dashboard', 1.85, 0.16, 0.51, 0, 0.94, 0.76, black)
  dash.rotation.x = -0.08
  const display = box(cabin, 'instrument display', 0.29, 0.072, 0.025, -0.38, 1.04, 0.49, blue)
  display.rotation.x = 0.24
  const wheel = CreateCylinder('steering center', { diameter: 0.13, height: 0.055, tessellation: 12 }, scene)
  wheel.parent = cabin
  wheel.position.set(-0.40, 0.98, 0.40)
  wheel.rotation.x = Math.PI / 2
  wheel.material = black
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6
    const rim = box(cabin, 'steering rim', 0.09, 0.031, 0.032,
      -0.40 + 0.152 * Math.cos(angle), 0.98 + 0.152 * Math.sin(angle), 0.40, black)
    rim.rotation.z = angle + Math.PI / 2
  }
  for (const side of [-1, 1]) {
    const pillar = box(cabin, 'windscreen pillar', 0.055, 0.51, 0.08, side * 0.8, 1.18, 0.63, black)
    pillar.rotation.z = side * 0.28
    pillar.rotation.x = -0.42
    box(cabin, 'door trim', 0.1, 0.28, 1.6, side * 0.82, 0.93, -0.25, black)
  }
  box(cabin, 'headliner', 1.61, 0.065, 1.52, 0, 1.47, -0.20, black)
  const bonnet = box(cabin, 'bonnet', 1.62, 0.055, 1.08, 0, 0.76, 1.65, colors[0])

  const vehicles = new Map<string, ReturnType<typeof carModel> & { key: string }>()
  let cameraKey = ''
  let lookAngle = 0
  let lookPitch = 0
  function render(race: Race, focus: Driver, view: string, displayTime: number) {
    loadRoad(focus.s)
    landscape.position.copyFrom(position(focus.s, 0, -3.05))
    const used = new Set<string>()
    function vehicle(id: string, s: number, x: number, model: number, truck: boolean, heading: number, damage = 0) {
      used.add(id)
      const key = `${model}:${truck}`
      let current = vehicles.get(id)
      if (current?.key !== key) {
        current?.model.dispose()
        current = { key, ...carModel(model, truck) }
        vehicles.set(id, current)
      }
      current.model.position = position(s, x)
      current.model.rotation.y = frame(s).yaw + heading
      current.model.rotation.z = damage > 0.45 ? 0.033 : 0
      for (const scratch of current.scratches) scratch.setEnabled(damage > 0.04)
      current.model.setEnabled(view !== 'passenger' || id !== focus.id)
    }
    for (const t of trafficNear(focus.s, Math.max(displayTime, 0), 60, 410)) {
      vehicle(`t${t.id}`, t.s, t.x, t.car, t.truck, t.speed < 0 ? Math.PI : 0)
    }
    const drivers = race.drivers.some(driver => driver.id === focus.id) ? race.drivers : [...race.drivers, focus]
    for (const driver of drivers) {
      const pose = driver.id === focus.id ? focus : driver
      if (Math.abs(pose.s - focus.s) > 420) continue
      vehicle(pose.id, pose.s, pose.x, pose.car, false,
        pose.status === 'crashed' ? 0.55 : pose.lateral * 0.029, pose.body)
    }
    for (const [id, current] of vehicles) {
      if (used.has(id)) continue
      current.model.dispose()
      vehicles.delete(id)
    }

    const key = `${focus.id}:${view}`
    if (key !== cameraKey) { lookAngle = 0; lookPitch = 0 }
    let cameraPosition: Vector3
    let target: Vector3
    cabin.setEnabled(view === 'passenger')
    if (view === 'menu') {
      cameraPosition = position(focus.s - 8.7, focus.x - 3.2, 2.25)
      target = position(focus.s, focus.x - 1.65, 1.76)
    } else if (view === 'passenger') {
      cabin.position = position(focus.s, focus.x)
      cabin.rotation.y = frame(focus.s).yaw
      bonnet.material = colors[focus.car]
      cameraPosition = position(focus.s - 0.13, focus.x + 0.32, 1.21)
      const direction = frame(focus.s).yaw + lookAngle
      target = cameraPosition.add(new Vector3(Math.sin(direction) * 25, 0.2 + lookPitch * 12, Math.cos(direction) * 25))
    } else {
      const origin = position(focus.s, focus.x, 0)
      const yaw = frame(focus.s).yaw
      const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      cameraPosition = origin.subtract(forward.scale(view === 'spectator' ? 10 : 7.3))
      cameraPosition.y += view === 'spectator' ? 4.5 : 3.15
      target = origin.add(forward.scale(13))
      target.y += 1.34
    }
    if (key !== cameraKey || view === 'passenger' || Vector3.Distance(camera.position, cameraPosition) > 25) {
      camera.position.copyFrom(cameraPosition)
    } else {
      const blend = 1 - Math.exp(-engine.getDeltaTime() / 38)
      Vector3.LerpToRef(camera.position, cameraPosition, blend, camera.position)
    }
    cameraKey = key
    camera.fov = view === 'menu' ? 0.85 : 0.91 + focus.speed * 0.0026
    camera.setTarget(target)
    scene.render()
  }

  window.addEventListener('resize', () => engine.resize())
  return {
    engine, render,
    look(dx: number, dy: number) {
      lookAngle = clamp(lookAngle + dx * 0.006, -1.9, 1.9)
      lookPitch = clamp(lookPitch + dy * 0.009, -0.65, 0.65)
    },
  }
}
