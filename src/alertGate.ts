// Whether an alert is on the screen. While one is, the buttons and the dial clear it instead of
// doing what they normally do (see useHardware.ts), and it holds on to the back button and the
// button above the dial too, so that clearing it never leaves the app or opens DeskThing's menu.
type Listener = (showing: boolean) => void;

const listeners = new Set<Listener>();

export const alertGate = {
  showing: false,
  dismiss: () => {},
  set(showing: boolean, dismiss: () => void) {
    this.dismiss = dismiss;
    if (showing === this.showing) return;
    this.showing = showing;
    listeners.forEach((f) => f(showing));
  },
  subscribe(f: Listener) {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  },
};
