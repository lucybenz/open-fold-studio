import { BufferGeometry, LineBasicMaterial, LineLoop } from 'three';

export function createPreviewOutline(points) {
  const geometry = new BufferGeometry().setFromPoints(points);
  const material = new LineBasicMaterial({
    color: 0xe0e5eb,
    depthTest: false,
    depthWrite: false,
  });
  const outline = new LineLoop(geometry, material);
  // Draw the editing guide after the opaque panels, including their back edges.
  outline.renderOrder = 10;
  return outline;
}
