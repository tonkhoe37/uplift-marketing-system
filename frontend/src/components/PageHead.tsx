import type { ReactNode } from 'react';

interface Props {
  title: string;
  description?: ReactNode;
  extra?: ReactNode;
}

export function PageHead({ title, description, extra }: Props) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {extra && <div>{extra}</div>}
    </div>
  );
}
