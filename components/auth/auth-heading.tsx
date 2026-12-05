export function AuthHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6 space-y-1">
      <h1 className="text-2xl font-bold text-navy-900">{title}</h1>
      {description && <p className="text-sm text-navy-500">{description}</p>}
    </div>
  );
}
