import { encode } from 'uqr';

import { qrPath } from '../qr-path';

const LABEL = 'QR code para cadastrar no app autenticador';
// The design draws 21 modules of 6 px; a real code has more, so the box is a little larger to keep
// each module readable by a phone camera.
const SIZE_PX = 144;

// Dark modules on a light box even in the dark theme: the authenticator apps cannot read a QR
// code the other way around. The box brings the margin the reading needs.
export function QrCode({ value }: { value: string }) {
  const { data, size } = encode(value, { border: 0 });

  return (
    <div className="flex-none rounded-md bg-text p-3">
      <svg
        role="img"
        aria-label={LABEL}
        viewBox={`0 0 ${size} ${size}`}
        width={SIZE_PX}
        height={SIZE_PX}
        shapeRendering="crispEdges"
        className="block"
      >
        <path d={qrPath(data)} fill="var(--dz-bg)" />
      </svg>
    </div>
  );
}
