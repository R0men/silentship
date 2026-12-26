/**
 * A section of the home page on the shared grid: the heading and what belongs to it in the first of four modules
 * (the rail), the content in the other three. Every column inside starts on a module line (`.grid` in globals.css).
 */
export default function Section({ id, title, rail, children, ref }) {
  const titleId = `${id}-title`;
  return (
    <section className="section grid" id={id} aria-labelledby={titleId} ref={ref}>
      <div className="rail">
        <h2 id={titleId}>{title}</h2>
        {rail}
      </div>
      <div className="section-body">{children}</div>
    </section>
  );
}
