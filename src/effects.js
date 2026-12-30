// Parameter spec: [key, label, default, min, max, step]. A string default starting with '#' is a colour.
export const EFFECTS = {
  blur: { name: 'Gaussian blur', params: [['radius', 'Radius', 12, 0, 120, 0.5]] },
  dirblur: { name: 'Directional blur', params: [['length', 'Length', 40, 0, 250, 1], ['angle', 'Angle', 0, -180, 180, 1]] },
  zoomblur: { name: 'Zoom blur', params: [['amount', 'Amount', 0.15, 0, 0.6, 0.005]] },
  color: { name: 'Colour correction', params: [['brightness', 'Brightness', 0, -1, 1, 0.01], ['contrast', 'Contrast', 0, -1, 1, 0.01], ['saturation', 'Saturation', 0, -1, 1, 0.01], ['exposure', 'Exposure', 0, -3, 3, 0.05], ['temperature', 'Temperature', 0, -1, 1, 0.01], ['tint', 'Tint', 0, -1, 1, 0.01], ['hue', 'Hue', 0, -180, 180, 1]] },
  chroma: { name: 'Chroma key', params: [['color', 'Key colour', '#00ff00'], ['tolerance', 'Tolerance', 0.25, 0, 1, 0.005], ['softness', 'Softness', 0.1, 0, 0.5, 0.005], ['spill', 'Spill removal', 0.6, 0, 1, 0.01]] },
  lumakey: { name: 'Luma key', params: [['threshold', 'Threshold', 0.1, 0, 1, 0.005], ['softness', 'Softness', 0.1, 0, 0.5, 0.005]] },
  shadow: { name: 'Drop shadow', params: [['color', 'Colour', '#000000'], ['distance', 'Distance', 24, 0, 200, 1], ['angle', 'Angle', 150, -180, 180, 1], ['softness', 'Softness', 6, 0, 80, 0.5], ['opacity', 'Opacity', 0.8, 0, 1, 0.01]] },
  outline: { name: 'Outline / stroke', params: [['color', 'Colour', '#ffffff'], ['width', 'Width', 8, 0, 40, 0.5]] },
  glow: { name: 'Glow', params: [['radius', 'Radius', 24, 0, 100, 1], ['intensity', 'Intensity', 0.8, 0, 3, 0.05]] },
  vignette: { name: 'Vignette', params: [['amount', 'Amount', 0.6, 0, 1, 0.01], ['size', 'Size', 0.45, 0, 1, 0.01]] },
  mask: { name: 'Mask (rect / ellipse)', params: [['ellipse', 'Ellipse (0/1)', 0, 0, 1, 1], ['x', 'Centre X', 0.5, -0.5, 1.5, 0.005], ['y', 'Centre Y', 0.5, -0.5, 1.5, 0.005], ['w', 'Width', 0.6, 0, 2, 0.005], ['h', 'Height', 0.6, 0, 2, 0.005], ['feather', 'Feather', 0.02, 0, 0.5, 0.005], ['invert', 'Invert (0/1)', 0, 0, 1, 1]] },
  mirror: { name: 'Mirror / flip', params: [['flipX', 'Flip X (0/1)', 1, 0, 1, 1], ['flipY', 'Flip Y (0/1)', 0, 0, 1, 1], ['reflect', 'Reflect half (0/1)', 0, 0, 1, 1]] },
  rgbsplit: { name: 'RGB split', params: [['amount', 'Amount', 10, 0, 80, 0.5], ['angle', 'Angle', 0, -180, 180, 1]] },
  glitch: { name: 'Glitch', params: [['amount', 'Amount', 0.4, 0, 1, 0.01]] },
  pixelate: { name: 'Pixelate', params: [['size', 'Block size', 12, 1, 100, 1]] },
  wave: { name: 'Wave warp', params: [['amplitude', 'Amplitude', 12, 0, 100, 0.5], ['wavelength', 'Wavelength', 160, 10, 600, 1], ['speed', 'Speed', 2, -10, 10, 0.1]] },
  bulge: { name: 'Bulge / pinch', params: [['amount', 'Amount', 0.4, -1, 1, 0.01], ['radius', 'Radius', 0.5, 0.05, 1, 0.01]] },
  grain: { name: 'Film grain', params: [['amount', 'Amount', 0.12, 0, 0.6, 0.005]] },
  sharpen: { name: 'Sharpen', params: [['amount', 'Amount', 0.6, 0, 3, 0.05]] },
  posterize: { name: 'Posterize', params: [['levels', 'Levels', 6, 2, 32, 1]] },
  invert: { name: 'Invert', params: [['amount', 'Amount', 1, 0, 1, 0.01]] },
};

export const BLEND_MODES = ['normal', 'add', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'difference', 'soft light'];
export const TRANSITIONS = ['none', 'fade', 'flash white', 'flash black', 'blur', 'zoom', 'zoom blur', 'luma fade', 'wipe', 'slide left', 'slide right', 'slide up', 'slide down', 'spin', 'glitch'];
export const TEXT_ANIMS = ['none', 'word pop', 'word rise', 'word by word', 'typewriter', 'drop spin', 'letter bounce', 'wave'];

export const makeEffect = (type) => ({
  type,
  on: true,
  p: Object.fromEntries(EFFECTS[type].params.map(([k, , d]) => [k, d])),
});
