export function FormErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert" className="animate-pop list-inside list-disc rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-900">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}
