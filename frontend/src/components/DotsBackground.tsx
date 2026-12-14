// Same dotted grid as the sign-in page: 22px tiles, soft ellipse mask, slow drift, hidden under 450px.
// The drift keyframes are the real signin-drift ones from index.css (66px = three whole tiles, so it loops cleanly).
export default function DotsBackground() {
  return (
    <div
      className="max-xs:hidden fixed inset-0 overflow-hidden pointer-events-none [mask-image:radial-gradient(ellipse_70%_60%_at_50%_45%,#000_15%,transparent_75%)]"
      aria-hidden="true"
    >
      <div className="absolute -inset-[70px] [background-image:radial-gradient(rgba(255,255,255,0.18)_1.2px,transparent_1.5px)] [background-size:22px_22px] will-change-transform animate-signin-drift motion-reduce:animate-none" />
    </div>
  )
}
