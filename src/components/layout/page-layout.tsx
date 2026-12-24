import { ReactNode } from 'react';

export interface PageLayoutProps {
  header: ReactNode;
  controls: ReactNode;
  table: ReactNode;
}

export function PageLayout({ header, controls, table }: PageLayoutProps) {
  return (
    <div className="h-full flex flex-col">
      <div className="sticky top-0 z-10 bg-background border-b">
        <div className="space-y-6 p-6 max-w-full">
          {header}
          {controls}
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        <div className="relative p-6 max-w-full h-full overflow-auto">
          {table}
        </div>
      </div>
    </div>
  );
}
