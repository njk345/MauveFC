import type { ReactNode } from "react";

export function PageHeading({
  title,
  slogan,
  note,
  children,
}: {
  title: string;
  slogan: string;
  /** Only for something the page needs you to know. */
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p className="page-slogan">{slogan}</p>
        {note && <p>{note}</p>}
      </div>
      {children}
    </div>
  );
}
