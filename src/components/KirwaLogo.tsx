export function KirwaLogo({
  size = 'md',
  tone = 'teal',
}: {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'teal' | 'light';
}) {
  const box =
    size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-14 w-14 rounded-2xl' : 'h-10 w-10 rounded-xl';
  const ring = tone === 'light' ? 'ring-2 ring-white/40' : 'ring-2 ring-[#0E7D90]/40';

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-slate-200 shadow-sm ${box} ${ring}`}
      title="Kirwa Analytics Founder"
    >
      <img
        src="/assets/owner-logo.jpg"
        alt="Emmanuel Cheborge"
        className="h-full w-full object-cover object-center"
      />
    </div>
  );
}
