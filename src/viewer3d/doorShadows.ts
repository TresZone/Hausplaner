/** Which shadow maps must be drawn again after a frame. */
export interface ShadowRefresh {
  /** The sun's shadow map (cheap: one picture). */
  readonly sun: boolean;
  /** The lamps' shadow maps (expensive: six pictures per lamp). */
  readonly lamps: boolean;
}

/**
 * Keeps shadows in step with swinging doors. The sun's shadow follows the leaf while it moves. Lamp shadows
 * are drawn only after real changes (six pictures per lamp), so they are drawn again once the door has
 * stopped: a closed door then keeps the lamp light in its room, an opened one lets it out into the hall.
 */
export class DoorShadowWatch {
  private moving = false;

  /** Call once per frame with whether a door moved in that frame. */
  update(doorMoved: boolean): ShadowRefresh | null {
    if (doorMoved) {
      this.moving = true;
      return { sun: true, lamps: false };
    }
    if (!this.moving) return null;
    this.moving = false;
    return { sun: true, lamps: true };
  }
}
