<script lang="ts">
  import { onMount } from 'svelte'
  import { GameBoyScene, type Joypad } from './gameboy-scene'

  interface Props {
    /** Canvas whose contents appear on the Game Boy's screen. */
    screen: HTMLCanvasElement
    /** Where clicks on the model's buttons go, and what it shows as held. */
    joypad: Joypad
    onerror?: (message: string) => void
  }

  let { screen, joypad, onerror }: Props = $props()

  let canvas: HTMLCanvasElement

  onMount(() => {
    const scene = new GameBoyScene(canvas, screen, joypad, (message) =>
      onerror ? onerror(message) : console.error(message),
    )
    return () => scene.dispose()
  })
</script>

<canvas bind:this={canvas}></canvas>

<style>
  canvas {
    position: fixed;
    inset: 0;
    display: block;
    width: 100vw;
    height: 100dvh;
    /* OrbitControls and the model's buttons handle touch themselves; don't let the
       page scroll/zoom. */
    touch-action: none;
  }
</style>
