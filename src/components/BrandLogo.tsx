/**
 * SwingDanceSpot brand mark: NBA-style split badge (ink + ember) with a cream
 * silhouette of a swing-dancing couple. Asset: /swingdancespot-logo.png
 * (transparent corners; same art as /favicon-32.png and /apple-touch-icon.png).
 */
export function BrandLogo({ className = "h-[38px] w-auto" }: { className?: string }) {
  return (
    <img
      src="/swingdancespot-logo.png"
      alt="SwingDanceSpot"
      width={143}
      height={256}
      draggable={false}
      className={`${className} object-contain select-none`}
    />
  );
}
