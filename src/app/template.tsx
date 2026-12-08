// Re-mounted on every navigation, so each new page fades in instead of snapping into place.
export default function Template({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="page-in">{children}</div>;
}
