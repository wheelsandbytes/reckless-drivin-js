// Runs in the page before the game loads (page.addInitScript): replaces navigator.getGamepads.
export function fakePads() {
  // window.fakePad.buttons: index -> value; .axes; .connected; .mapping. fakePad2 is a second pad.
  const make = (connected) => ({ connected, buttons: {}, axes: [0, 0, 0, 0], mapping: 'standard' });
  window.fakePad = make(true);
  window.fakePad2 = make(false);
  navigator.getGamepads = () => [window.fakePad, window.fakePad2].map((f, index) => {
    if (!f.connected) return null;
    const buttons = Array.from({ length: 17 }, (_, i) => ({ value: f.buttons[i] ?? 0, pressed: (f.buttons[i] ?? 0) > 0.1, touched: false }));
    return { id: 'Fake Standard Pad', index, connected: true, mapping: f.mapping, timestamp: performance.now(), buttons, axes: [...f.axes] };
  });
}
