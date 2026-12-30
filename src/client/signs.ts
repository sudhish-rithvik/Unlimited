import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { Stage } from './stage.ts'

const BLUE = '#0b4aa2', FONT = '"DIN Alternate", "DIN Condensed", "Bahnschrift", "Roboto Condensed", "Arial Narrow", sans-serif'
type G = CanvasRenderingContext2D
export type Sign = { key: string; w: number; h: number; round?: boolean; draw: (g: G, w: number, h: number) => void }

function panel(g: G, w: number, h: number, fill = BLUE, line = '#fff') {
  g.fillStyle = line; g.beginPath(); g.roundRect(0, 0, w, h, h * 0.06); g.fill()
  const b = Math.min(w, h) * 0.018
  g.fillStyle = fill; g.beginPath(); g.roundRect(b, b, w - 2 * b, h - 2 * b, h * 0.055); g.fill()
  g.strokeStyle = line; g.lineWidth = b; g.beginPath(); g.roundRect(b * 2.4, b * 2.4, w - 4.8 * b, h - 4.8 * b, h * 0.045); g.stroke()
}
function text(g: G, value: string, x: number, y: number, size: number, max: number, align: CanvasTextAlign = 'left', color = '#fff') {
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.font = `600 ${size}px ${FONT}`
  g.fillText(value, x, y, max)
}
/** White oval with the motorway's number. */
function shield(g: G, label: string, x: number, y: number, h: number) {
  const w = h * 1.65
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x, y - h / 2, w, h, h * 0.32); g.fill()
  g.fillStyle = BLUE; g.beginPath(); g.roundRect(x + h * 0.07, y - h * 0.43, w - h * 0.14, h * 0.86, h * 0.27); g.fill()
  text(g, label, x + w / 2, y + h * 0.03, h * 0.7, w * 0.8, 'center')
  return w
}
function arrow(g: G, x: number, y: number, size: number, angle: number) {
  g.save(); g.translate(x, y); g.rotate(angle); g.fillStyle = '#fff'; g.beginPath()
  g.moveTo(0, -size / 2); g.lineTo(size * 0.32, -size * 0.1); g.lineTo(size * 0.1, -size * 0.1); g.lineTo(size * 0.1, size / 2)
  g.lineTo(-size * 0.1, size / 2); g.lineTo(-size * 0.1, -size * 0.1); g.lineTo(-size * 0.32, -size * 0.1); g.closePath(); g.fill(); g.restore()
}
/** Exit symbol: a line leaving a double carriageway. */
function exitMark(g: G, x: number, y: number, h: number, cross: boolean) {
  g.strokeStyle = '#fff'; g.lineWidth = h * 0.11; g.lineCap = 'round'
  if (cross) { g.beginPath(); g.moveTo(x, y - h / 2); g.lineTo(x, y + h / 2); g.moveTo(x - h / 2, y); g.lineTo(x + h / 2, y); g.stroke(); return }
  g.beginPath(); g.moveTo(x - h * 0.16, y - h / 2); g.lineTo(x - h * 0.16, y + h / 2); g.moveTo(x + h * 0.06, y - h / 2); g.lineTo(x + h * 0.06, y + h / 2)
  g.moveTo(x + h * 0.06, y + h * 0.28); g.quadraticCurveTo(x + h * 0.14, y, x + h * 0.46, y - h * 0.3); g.stroke()
}
const isCross = (name: string) => /Kreuz|Dreieck/.test(name)

export const SIGNS = {
  announce: (name: string, ref: string | undefined, distance: string): Sign => ({
    key: `an/${name}/${distance}`, w: 5.2, h: 2.7, draw: (g, w, h) => {
      panel(g, w, h)
      exitMark(g, w * 0.12, h * 0.3, h * 0.34, isCross(name))
      if (ref) { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(w * 0.77, h * 0.14, w * 0.17, h * 0.24, h * 0.05); g.fill(); text(g, ref, w * 0.855, h * 0.27, h * 0.18, w * 0.15, 'center', BLUE) }
      text(g, name, w * 0.06, h * 0.6, h * 0.22, w * 0.88)
      text(g, distance, w * 0.06, h * 0.83, h * 0.17, w * 0.6)
    },
  }),
  exit: (name: string): Sign => ({
    key: `ex/${name}`, w: 4.6, h: 1.9, draw: (g, w, h) => {
      panel(g, w, h)
      text(g, name, w * 0.07, h * 0.33, h * 0.25, w * 0.66)
      text(g, isCross(name) ? 'Abfahrt' : 'Ausfahrt', w * 0.07, h * 0.69, h * 0.27, w * 0.66)
      arrow(g, w * 0.86, h * 0.5, h * 0.62, Math.PI / 4)
    },
  }),
  through: (ref: string, places: string[], lanes: number): Sign => ({
    key: `th/${ref}/${places}/${lanes}`, w: 3.4 * Math.max(1.6, lanes - 0.6), h: 3, draw: (g, w, h) => {
      panel(g, w, h)
      shield(g, ref.replace('A ', ''), w * 0.06, h * 0.24, h * 0.22)
      places.forEach((p, i) => text(g, p, w * 0.06 + (i ? 0 : 0), h * (0.47 + i * 0.2), h * 0.2, w * 0.88))
      for (let i = 0; i < lanes; i++) arrow(g, w * (i + 0.5) / lanes, h * 0.87, h * 0.2, Math.PI)
    },
  }),
  turnoff: (name: string, ref: string | undefined): Sign => ({
    key: `to/${name}`, w: 4.4, h: 3, draw: (g, w, h) => {
      panel(g, w, h)
      exitMark(g, w * 0.13, h * 0.25, h * 0.28, isCross(name))
      if (ref) text(g, ref, w * 0.93, h * 0.25, h * 0.2, w * 0.3, 'right')
      text(g, name.replace('Kreuz ', '').replace('Dreieck ', ''), w * 0.06, h * 0.56, h * 0.21, w * 0.88)
      arrow(g, w * 0.86, h * 0.8, h * 0.26, Math.PI / 4)
    },
  }),
  distances: (ref: string, rows: [string, number][]): Sign => ({
    key: `di/${ref}/${rows}`, w: 5, h: 3.1, draw: (g, w, h) => {
      panel(g, w, h)
      shield(g, ref.replace('A ', ''), w * 0.06, h * 0.2, h * 0.2)
      rows.forEach(([n, km], i) => { const y = h * (0.45 + i * 0.21); text(g, n, w * 0.06, y, h * 0.19, w * 0.6); text(g, `${km} km`, w * 0.94, y, h * 0.19, w * 0.32, 'right') })
    },
  }),
  limit: (value: number): Sign => ({
    key: `li/${value}`, w: 1, h: 1, round: true, draw: (g, w) => {
      const r = w / 2
      g.fillStyle = '#e9e9e6'; g.beginPath(); g.arc(r, r, r, 0, 7); g.fill()
      if (value) {
        g.strokeStyle = '#b3101a'; g.lineWidth = w * 0.13; g.beginPath(); g.arc(r, r, r * 0.86, 0, 7); g.stroke()
        text(g, String(value), r, r * 1.05, w * (value > 99 ? 0.4 : 0.5), w * 0.68, 'center', '#111')
      } else {
        g.strokeStyle = '#1a1a1a'; g.lineWidth = w * 0.02; g.beginPath(); g.arc(r, r, r * 0.95, 0, 7); g.stroke()
        g.save(); g.beginPath(); g.arc(r, r, r * 0.94, 0, 7); g.clip(); g.lineWidth = w * 0.025
        for (let i = -2; i <= 2; i++) { const o = i * w * 0.055; g.beginPath(); g.moveTo(o, w + o); g.lineTo(w + o, o); g.stroke() }
        g.restore()
      }
    },
  }),
  beacon: (bars: number): Sign => ({
    key: `be/${bars}`, w: 0.45, h: 1.2, draw: (g, w, h) => {
      panel(g, w, h); g.fillStyle = '#fff'
      for (let i = 0; i < bars; i++) { const y = h * (0.8 - i * 0.24); g.beginPath(); g.moveTo(w * 0.1, y); g.lineTo(w * 0.9, y - h * 0.12); g.lineTo(w * 0.9, y - h * 0.24); g.lineTo(w * 0.1, y - h * 0.12); g.fill() }
    },
  }),
}

/** Turns sign descriptions into shared textures and places flat panels that use them. */
export class SignShop {
  private readonly made = new Map<string, { material: PBRMaterial; uses: number }>()
  private readonly stage: Stage
  constructor(stage: Stage) { this.stage = stage }

  /** Panel centred at a map point, facing against `yaw` (towards a driver who heads along it). */
  place(sign: Sign, x: number, y: number, z: number, yaw: number) {
    const { stage } = this
    let entry = this.made.get(sign.key)
    if (!entry) {
      const px = sign.round ? 256 : Math.min(150, 1024 / sign.w), tw = sign.round ? 256 : 2 ** Math.round(Math.log2(sign.w * px)), th = sign.round ? 256 : 2 ** Math.round(Math.log2(sign.h * px))
      const t = new DynamicTexture(sign.key, { width: tw, height: th }, stage.scene, true)
      const g = t.getContext() as unknown as G
      g.clearRect(0, 0, tw, th); g.save(); g.scale(tw / (sign.w * 100), th / (sign.h * 100))
      sign.draw(g, sign.w * 100, sign.h * 100); g.restore(); t.update(true)
      t.hasAlpha = true; t.anisotropicFilteringLevel = 8
      const material = stage.material('sign')
      material.albedoTexture = t; material.roughness = 0.42; material.metallic = 0
      material.transparencyMode = 1; material.alphaCutOff = 0.5
      // Retroreflective film returns some light towards the viewer.
      material.emissiveTexture = t; material.emissiveColor = Color3.White(); 
      const shine = () => { material.emissiveIntensity = stage.sky === 'night' ? 0.16 : 0.1 }
      shine(); stage.relit.push(shine); material.onDisposeObservable.add(() => { stage.relit.splice(stage.relit.indexOf(shine), 1) })
      entry = { material, uses: 0 }; this.made.set(sign.key, entry)
    }
    entry.uses++
    const mesh = new Mesh('sign', stage.scene), data = new VertexData(), a = sign.w / 2, b = sign.h / 2
    data.positions = [-a, -b, 0, a, -b, 0, a, b, 0, -a, b, 0]; data.normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]
    data.uvs = [0, 0, 1, 0, 1, 1, 0, 1]; data.indices = [0, 1, 2, 0, 2, 3]
    data.applyToMesh(mesh)
    mesh.parent = stage.world; mesh.position.set(x, y, z); mesh.rotation.y = yaw
    mesh.material = entry.material; mesh.receiveShadows = true; mesh.isPickable = false
    mesh.onDisposeObservable.add(() => {
      if (--entry.uses === 0) { entry.material.dispose(false, true); this.made.delete(sign.key) }
    })
    return mesh
  }
}
