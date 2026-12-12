interface PlaceholderPageProps {
  title: string;
  description: string;
}

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div className="page-pad">
      <h1>{title}</h1>
      <div className="card" style={{ marginTop: 16 }}>
        <p className="muted" style={{ lineHeight: 1.5 }}>
          {description}
        </p>
      </div>
    </div>
  );
}
