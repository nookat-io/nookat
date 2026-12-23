import { useEffect, useRef } from 'react';

export function LogLines({ lines }: { lines: string[] }) {
  const logBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = logBox.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [lines]);

  return (
    <div
      ref={logBox}
      role="log"
      className="bg-muted/50 rounded-md p-3 max-h-32 overflow-y-auto"
    >
      <div className="space-y-1">
        {lines.map((line, index) => (
          <div
            key={index}
            className="text-xs font-mono text-muted-foreground wrap-anywhere"
          >
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}
