// The app mark: a clapperboard with "INT." on the board (docs/0005-ui-components.md).
// The 16 px drawing for dark grounds, from docs/design/icon/s16-dark.svg. Decorative: the product name stands next to it.
export function AppMark() {
  return (
    <svg aria-hidden width={16} height={16} viewBox="0 0 16 16" shapeRendering="crispEdges" className="flex-none">
      <path fill="#FAFAFA" d="M0 8h16v8h-16zM0 4h16v3h-16zM0 2h6v1h-6zM5 1h6v1h-6zM10 0h6v1h-6z" />
      <path fill="#18181B" d="M1 9h14v6h-14z" />
      <path fill="#FAFAFA" d="M1 10h3v1h-3zM2 10h1v4h-1zM1 13h3v1h-3zM5 10h1v4h-1zM8 10h1v4h-1zM6 11h1v1h-1zM7 12h1v1h-1zM10 10h3v1h-3zM11 10h1v4h-1zM13 13h1v1h-1z" />
      <path fill="#EA580C" d="M0 4h2v1h-2zM4 4h2v1h-2zM8 4h2v1h-2zM12 4h2v1h-2zM0 5h1v1h-1zM3 5h2v1h-2zM7 5h2v1h-2zM11 5h2v1h-2zM15 5h1v1h-1zM2 6h2v1h-2zM6 6h2v1h-2zM10 6h2v1h-2zM14 6h2v1h-2z" />
    </svg>
  );
}
