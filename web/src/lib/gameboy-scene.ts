import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Button } from 'game-koi'
import { BUTTON_NODES, DPAD_NODE, diffHeld, dpadDirections } from './gameboy-buttons'
// `?url` has Vite copy the model into the build and hand back its final URL, base
// path included — so it resolves under GitHub Pages' /DeskBound/ prefix.
import modelUrl from '../assets/gb_model.glb?url'

/**
 * What the scene needs from the emulator to make the model's buttons work. `Emulator`
 * implements it; the scene itself stays free of Svelte and of GameKoi.
 */
export interface Joypad {
  /** Buttons the running machine holds, from any input — or null when none runs. */
  readonly held: ReadonlySet<Button> | null
  press(button: Button): void
  release(button: Button): void
  /**
   * Calls `listener` whenever a machine starts with an empty joypad (first ROM, or
   * a reload). Returns the unsubscribe function.
   */
  onReset(listener: () => void): () => void
}

// --- Pressable buttons -------------------------------------------------------------
//
// Every button on the model is its own node with its own origin, and none is rotated,
// so "into the body" is the same direction for all of them: Blender's -Z, which the
// exporter turns into -Y in the frame each node's `position` lives in. A press is
// therefore just a small negative offset in y. The depths are real-world metres —
// the buttons stand about 1.3 mm proud of the body, so 1.1 mm leaves them just
// showing — and stay correct however the model is scaled, because they are applied
// inside it.
const BUTTON_DEPTH = 0.0011
// The D-pad rocks rather than sinking: one piece on a central pivot. Its origin sits
// at mid-height, so a pure tilt would lift the far edge out of the body; a small sink
// as well puts the pivot below the pad, where a real rocker's is. Much past 8 degrees
// the pressed arm's tip would dip below the body's surface.
const DPAD_TILT = THREE.MathUtils.degToRad(8)
const DPAD_SINK = 0.0003
// Time constant of the press animation: each frame covers 1 - exp(-dt/tau) of the
// remaining distance, which looks the same at 60 Hz and 120 Hz.
const PRESS_TAU_SECONDS = 0.025
// Movement alone barely shows when the buttons are seen head-on, so a pressed button
// also glows. Emissive light adds to the material's own colour, so the red, grey and
// near-black buttons all turn the same unmistakable yellow.
const PRESS_GLOW = new THREE.Color('#ffd400')
const PRESS_GLOW_INTENSITY = 0.9

type Pressable = { node: THREE.Mesh; material: THREE.MeshStandardMaterial; rest: THREE.Vector3 }
type DPad = Pressable & { restQuaternion: THREE.Quaternion; halfWidth: number }

/**
 * A Game Boy model whose screen shows a live canvas, and whose buttons can be clicked
 * or tapped (several at once on a touchscreen).
 *
 * Adapted from game-koi's Three.js example. Framework-agnostic: the Svelte wrapper
 * (`GameBoyScene.svelte`) only creates and disposes it.
 */
export class GameBoyScene {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 100)
  readonly renderer: THREE.WebGLRenderer
  readonly controls: OrbitControls

  private readonly screenTexture: THREE.CanvasTexture
  private readonly screenMaterial: THREE.ShaderMaterial
  private readonly resizeObserver: ResizeObserver
  /** Removes every DOM listener the scene added. */
  private readonly listeners = new AbortController()
  private readonly unsubscribeReset: () => void

  // The loaded model and its buttons, once it is in the scene; until then nothing
  // can be pressed.
  private model: THREE.Object3D | null = null
  private readonly faceButtons = new Map<Button, Pressable>()
  private dpad: DPad | null = null

  // What each pointer that went down on a button is holding — decided once, on
  // pointerdown, and kept until it lifts. A pointer on the D-pad's dead centre holds
  // an empty list but is still here: it is pressing the pad, not orbiting the camera.
  private readonly pointerHolds = new Map<number, Button[]>()
  // The union of the above, as last sent to the emulator.
  private pointerHeld: ReadonlySet<Button> = new Set()
  // Latest mouse position for the hover cursor; the ray is cast once per frame.
  private hoverAt: { x: number; y: number } | null = null

  private readonly raycaster = new THREE.Raycaster()
  private readonly ndc = new THREE.Vector2()
  private lastFrame = performance.now() / 1000

  constructor(
    private readonly canvas: HTMLCanvasElement,
    screen: HTMLCanvasElement,
    private readonly joypad: Joypad,
    onError: (message: string) => void = console.error,
  ) {
    // The whole trick: a texture backed by the canvas the emulator draws into.
    this.screenTexture = new THREE.CanvasTexture(screen)
    // Linear filtering plus mipmaps, which on their own would blur the pixels into
    // mush — the screen material's shader below is what keeps them sharp. Plain
    // NearestFilter shimmers as the view moves, because the screen usually covers
    // fewer device pixels than its 160 texels.
    this.screenTexture.magFilter = THREE.LinearFilter
    this.screenTexture.minFilter = THREE.LinearMipmapLinearFilter
    this.screenTexture.generateMipmaps = true
    this.screenTexture.colorSpace = THREE.SRGBColorSpace
    // GLTFLoader sets flipY = false on every texture it loads; this one does not come
    // from the loader, and with three's default of true the game plays upside down.
    this.screenTexture.flipY = false

    this.scene.background = new THREE.Color(0x14181c)
    this.camera.position.set(0, 0.6, 4.2)

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    // Sharper sampling when the screen is seen at an angle, e.g. while orbiting.
    this.screenTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy()

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.2))
    const key = new THREE.DirectionalLight(0xffffff, 2)
    key.position.set(2, 3, 4)
    this.scene.add(key)
    // A weaker light from behind, so the back has some shape instead of flat ambient.
    const fill = new THREE.DirectionalLight(0xffffff, 0.8)
    fill.position.set(-2, 1, -4)
    this.scene.add(fill)

    this.screenMaterial = createScreenMaterial(this.screenTexture, screen)
    this.loadModel(onError)

    // Must come before OrbitControls is constructed, so these run first on the same
    // event: switching the controls off is what makes their own pointerdown handler
    // ignore a press that landed on a button.
    this.addPointerListeners()
    // A (re)loaded ROM starts a machine with an empty joypad, and GameKoi releases
    // everything the old one held. Pointer holds are dropped to match; a finger still
    // physically down then lifts into a pointerup that finds nothing to release.
    this.unsubscribeReset = joypad.onReset(() => this.dropPointerHolds())

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.minDistance = 2.5
    this.controls.maxDistance = 8

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.resize()

    this.renderer.setAnimationLoop(() => this.render())
  }

  dispose() {
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    this.listeners.abort()
    this.unsubscribeReset()
    for (const { material } of this.faceButtons.values()) material.dispose()
    this.dpad?.material.dispose()
    this.controls.dispose()
    this.screenMaterial.dispose()
    this.screenTexture.dispose()
    this.renderer.dispose()
  }

  private loadModel(onError: (message: string) => void) {
    new GLTFLoader().load(
      modelUrl,
      (gltf) => {
        const model = gltf.scene
        // Only the "Display" quad is swapped for the live screen. Its UVs span 0..1
        // over the one face, so the whole 160x144 frame lands on it.
        const display = model.getObjectByName('Display')
        if (!(display instanceof THREE.Mesh)) {
          onError('model has no "Display" mesh')
          return
        }
        display.material = this.screenMaterial

        // Modelled lying on its back; a quarter turn about X stands it up facing the
        // camera, with the cartridge slot on top.
        model.rotation.x = Math.PI / 2

        // The model is life-size in metres; scale to about two units tall and centre
        // on the origin, which is what OrbitControls circles.
        const box = new THREE.Box3().setFromObject(model)
        const size = box.getSize(new THREE.Vector3())
        model.scale.setScalar(2.2 / size.y)
        box.setFromObject(model)
        model.position.sub(box.getCenter(new THREE.Vector3()))

        // Found by the names they have in Blender, like "Display" above, and checked
        // here so that renaming one there fails loudly instead of leaving a dead button.
        try {
          for (const [name, button] of Object.entries(BUTTON_NODES)) {
            this.faceButtons.set(button, pressable(model, name))
          }
          const pad = pressable(model, DPAD_NODE)
          // The pad's size in its own frame, for the dead zone. Its scale is 1, so the
          // geometry's bounding box is already in metres.
          pad.node.geometry.computeBoundingBox()
          const padSize = pad.node.geometry.boundingBox!.getSize(new THREE.Vector3())
          this.dpad = {
            ...pad,
            restQuaternion: pad.node.quaternion.clone(),
            halfWidth: Math.max(padSize.x, padSize.z) / 2,
          }
        } catch (e) {
          // Still show the model; it just has no clickable buttons.
          this.faceButtons.clear()
          onError(e instanceof Error ? e.message : String(e))
        }

        this.scene.add(model)
        this.model = model
      },
      undefined,
      (err) => onError(`error loading model: ${err}`),
    )
  }

  /**
   * Which buttons a pointer at this position would press, or null if it is not on a
   * button at all. The ray is tested against the *whole* model and only the nearest
   * hit counts, so a button seen through the body — from behind, say — is not pressed.
   */
  private buttonsAt(clientX: number, clientY: number): Button[] | null {
    if (!this.model || !this.dpad) return null
    const rect = this.canvas.getBoundingClientRect()
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const [hit] = this.raycaster.intersectObject(this.model, true)
    if (!hit) return null
    for (const [button, { node }] of this.faceButtons) {
      if (hit.object === node) return [button]
    }
    if (hit.object === this.dpad.node) {
      // Into the pad's own frame: this undoes the page's scale and the quarter turn
      // that stands the model up, leaving metres on the real pad.
      const p = this.dpad.node.worldToLocal(hit.point.clone())
      return dpadDirections(p.x, p.z, this.dpad.halfWidth)
    }
    return null
  }

  private addPointerListeners() {
    const { signal } = this.listeners
    const canvas = this.canvas

    canvas.addEventListener(
      'pointerdown',
      (event) => {
        const buttons = this.buttonsAt(event.clientX, event.clientY)
        if (buttons === null) return
        this.pointerHolds.set(event.pointerId, buttons)
        // Capture means the matching pointerup comes here wherever the pointer has
        // gone, so dragging off the model before letting go still releases.
        canvas.setPointerCapture(event.pointerId)
        this.controls.enabled = false
        this.applyPointerHolds()
      },
      { signal },
    )

    const end = (event: PointerEvent) => {
      if (!this.pointerHolds.delete(event.pointerId)) return
      this.applyPointerHolds()
      if (this.pointerHolds.size === 0) this.controls.enabled = true
    }
    canvas.addEventListener('pointerup', end, { signal })
    canvas.addEventListener('pointercancel', end, { signal })

    // pointermove can fire several times a frame, so only the latest position is
    // kept and the ray is cast in the render loop.
    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType === 'mouse') this.hoverAt = { x: event.clientX, y: event.clientY }
      },
      { signal },
    )
    canvas.addEventListener(
      'pointerleave',
      () => {
        this.hoverAt = null
        canvas.style.cursor = ''
      },
      { signal },
    )
  }

  /**
   * Sends the change in the pointers' combined held set to the emulator. With no ROM
   * running there is no machine to tell, and `pointerHeld` alone drives the model.
   */
  private applyPointerHolds() {
    const { next, press, release } = diffHeld(this.pointerHeld, this.pointerHolds.values())
    this.pointerHeld = next
    if (!this.joypad.held) return
    for (const b of release) this.joypad.release(b)
    for (const b of press) this.joypad.press(b)
  }

  private dropPointerHolds() {
    this.pointerHolds.clear()
    this.pointerHeld = new Set()
    this.controls.enabled = true
  }

  /** Eases every button toward where `held` says it should be. */
  private animateButtons(held: ReadonlySet<Button>, dt: number) {
    const k = 1 - Math.exp(-dt / PRESS_TAU_SECONDS)
    for (const [button, { node, material, rest }] of this.faceButtons) {
      const down = held.has(button)
      offset.set(0, down ? -BUTTON_DEPTH : 0, 0)
      node.position.lerp(offset.add(rest), k)
      glow(material, down, k)
    }
    const dpad = this.dpad
    if (!dpad) return
    // The held directions summed as a vector in the pad's frame (up is -z), so a
    // diagonal tilts toward the corner and opposite directions cancel.
    const x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
    const z = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0)
    if (x === 0 && z === 0) {
      tilt.copy(dpad.restQuaternion)
      offset.copy(dpad.rest)
    } else {
      // Rotating about (z, 0, -x) carries the point at (x, 0, z) toward -y: the
      // pressed side goes in.
      tiltAxis.set(z, 0, -x).normalize()
      tilt.setFromAxisAngle(tiltAxis, DPAD_TILT).premultiply(dpad.restQuaternion)
      offset.set(0, -DPAD_SINK, 0).add(dpad.rest)
    }
    // One piece, so it glows whole; the tilt is what shows the direction.
    glow(dpad.material, x !== 0 || z !== 0, k)
    dpad.node.quaternion.slerp(tilt, k)
    dpad.node.position.lerp(offset, k)
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (w === 0 || h === 0) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private render() {
    // GameKoi repaints its canvas on its own requestAnimationFrame schedule, so there
    // is no callback to hook — re-upload every frame. At 160x144 the cost is noise.
    this.screenTexture.needsUpdate = true

    // Capped so a tab coming back from the background does not take one huge step.
    const now = performance.now() / 1000
    const dt = Math.min(now - this.lastFrame, 0.1)
    this.lastFrame = now
    // Once a ROM runs, the model mirrors the emulator, so keyboard and gamepad presses
    // move it too; before that, the pointers are the only input there is.
    this.animateButtons(this.joypad.held ?? this.pointerHeld, dt)

    if (this.hoverAt) {
      this.canvas.style.cursor = this.buttonsAt(this.hoverAt.x, this.hoverAt.y) ? 'pointer' : ''
      this.hoverAt = null
    }

    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}

// Scratch objects for animateButtons, reused every frame.
const offset = new THREE.Vector3()
const tiltAxis = new THREE.Vector3()
const tilt = new THREE.Quaternion()

function pressable(root: THREE.Object3D, name: string): Pressable {
  const node = root.getObjectByName(name)
  if (!(node instanceof THREE.Mesh)) throw new Error(`model has no "${name}" mesh`)
  if (!(node.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error(`model's "${name}" does not have a standard (PBR) material`)
  }
  // A and B share one material in the glTF, and so do Start and Select. Each button
  // gets its own copy here, or pressing A would light B up as well.
  const material = node.material.clone()
  material.emissive.copy(PRESS_GLOW)
  material.emissiveIntensity = 0
  node.material = material
  return { node, material, rest: node.position.clone() }
}

/**
 * Fades the yellow in or out with the same easing as the motion, so the two read as
 * one press rather than a light snapping on ahead of the button.
 */
function glow(material: THREE.MeshStandardMaterial, on: boolean, k: number) {
  const target = on ? PRESS_GLOW_INTENSITY : 0
  material.emissiveIntensity += (target - material.emissiveIntensity) * k
}

/**
 * "Sharp bilinear" sampling: pixel art that stays crisp up close and antialiased
 * everywhere. Inside a texel the lookup snaps to the texel centre, like NearestFilter;
 * only across a texel boundary does it blend, over the width of one screen pixel.
 * When the screen is small that width exceeds a texel and it degrades into ordinary
 * linear + mipmap filtering. `textureGrad` gets the *unsnapped* UV derivatives, since
 * the snapped coordinate is flat inside a texel and would fool it into choosing mip 0.
 *
 * Like MeshBasicMaterial it ignores lights, keeping the emulator's colours intact.
 */
function createScreenMaterial(texture: THREE.Texture, screen: HTMLCanvasElement) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      texSize: { value: new THREE.Vector2(screen.width, screen.height) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec2 texSize;
      varying vec2 vUv;
      void main() {
        vec2 texel = vUv * texSize;
        vec2 seam = floor(texel + 0.5);
        vec2 pixelInTexels = max(fwidth(texel), vec2(1e-5));
        texel = seam + clamp((texel - seam) / pixelInTexels, -0.5, 0.5);
        gl_FragColor = textureGrad(map, texel / texSize, dFdx(vUv), dFdy(vUv));
        // The texture is sRGB, so the sample came back linear; convert to the
        // renderer's output space, which MeshBasicMaterial would do for us.
        #include <colorspace_fragment>
      }
    `,
  })
}
