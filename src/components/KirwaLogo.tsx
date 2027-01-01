import { useState } from 'react';
import ownerLogoImg from '../assets/owner-logo.jpg';

export function KirwaLogo({
  size = 'md',
  tone = 'teal',
}: {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'teal' | 'light';
}) {
  const [imgError, setImgError] = useState(false);

  const box =
    size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-14 w-14 rounded-2xl' : 'h-10 w-10 rounded-xl';
  const ring = tone === 'light' ? 'ring-2 ring-white/50' : 'ring-2 ring-[#1E3A8A]/25';
  const textSize = size === 'sm' ? 'text-xs' : size === 'lg' ? 'text-lg' : 'text-sm';

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#1E3A8A] shadow-sm ${box} ${ring}`}
      title="Emmanuel Cheborge — Kirwa Analytics"
    >
      {!imgError ? (
        <img
          src={ownerLogoImg}
          alt="Emmanuel Cheborge"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <span className={`font-display font-bold tracking-tight text-white ${textSize}`}>
          EC
        </span>
      )}
    </div>
  );
}

