let supportsDisplayTransition: boolean | undefined

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition
  if (
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText =
    'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  void window.getComputedStyle(probe).display
  probe.style.display = 'none'
  supportsDisplayTransition = window.getComputedStyle(probe).display === 'block'
  probe.remove()
  return supportsDisplayTransition
}

function supportsTopLayerExit(): boolean {
  return (
    Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay()
  )
}

/**
 * Waits for CSS exit transitions before closing a native top-layer element in browsers
 * that lack either `overlay` or true discrete `display` transitions.
 */
export async function closeTopLayer(
  element: HTMLElement,
  kind: 'dialog' | 'popover'
): Promise<void> {
  if (!supportsTopLayerExit()) {
    if (element.hasAttribute('data-closing')) return
    element.setAttribute('data-closing', '')
    const animations = element.getAnimations({ subtree: true })
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map(anim => anim.finished)),
        new Promise<void>(resolve => window.setTimeout(resolve, 420)),
      ])
    }
    if (!element.hasAttribute('data-closing')) return
    element.removeAttribute('data-closing')
  }

  if (kind === 'dialog' && element instanceof HTMLDialogElement) {
    if (element.open) element.close()
  } else if (
    kind === 'popover' &&
    'hidePopover' in element &&
    element.matches(':popover-open')
  ) {
    element.hidePopover()
  }
}
