import * as THREE from 'three';

function texture(width, height, draw) {
  if (typeof document === 'undefined') {
    const map = new THREE.DataTexture(new Uint8Array([40, 55, 65, 255]), 1, 1, THREE.RGBAFormat);
    map.needsUpdate = true;
    return map;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function createPanelTexture() {
  return texture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#14232d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#287aa1';
    ctx.fillRect(0, 0, w, 52);
    ctx.fillStyle = '#edf7fb';
    ctx.font = '600 25px sans-serif';
    ctx.fillText('FJSP CNC', 22, 35);
    ctx.font = '16px sans-serif';
    ctx.fillText('VMC 850', 390, 34);
    ctx.fillStyle = '#213844';
    ctx.fillRect(18, 72, 476, 92);
    ctx.fillStyle = '#7f9ba9';
    ctx.font = '14px sans-serif';
    ctx.fillText('POSITION / MACHINE', 34, 96);
    ctx.fillStyle = '#a8e1e8';
    ctx.font = '24px monospace';
    ['X', 'Y', 'Z'].forEach((axis, i) => {
      ctx.fillText(axis, 36 + i * 156, 137);
      ctx.fillText('—', 84 + i * 156, 137);
    });
    const labels = ['PROGRAM', 'SPINDLE', 'FEED', 'LOAD'];
    labels.forEach((label, i) => {
      const x = 18 + (i % 2) * 242;
      const y = 182 + Math.floor(i / 2) * 78;
      ctx.fillStyle = '#1d303b';
      ctx.fillRect(x, y, 230, 62);
      ctx.fillStyle = '#7f9ba9';
      ctx.font = '13px sans-serif';
      ctx.fillText(label, x + 14, y + 22);
      ctx.fillStyle = '#d2e6eb';
      ctx.font = '20px monospace';
      ctx.fillText('—', x + 14, y + 48);
    });
    ['AUTO', 'EDIT', 'MDI', 'JOG', 'HOME'].forEach((label, i) => {
      ctx.fillStyle = i === 0 ? '#287aa1' : '#2b424f';
      ctx.fillRect(18 + i * 96, 350, 88, 22);
      ctx.fillStyle = '#dcebf0';
      ctx.font = '11px sans-serif';
      ctx.fillText(label, 29 + i * 96, 365);
    });
  });
}
