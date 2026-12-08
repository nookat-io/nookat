import { describe, expect, it } from 'vitest';
import { crashHeadline, crashReportText, crashStack } from './crash-details';

function errorWithStack(stack: string) {
  const error = new TypeError('x is undefined');
  error.stack = stack;
  return error;
}

const componentStack = '\n    at ImagesTable\n    at ImagesPage';

describe('crash details', () => {
  it('names the error and its message', () => {
    expect(crashHeadline(new RangeError('Invalid time value'))).toBe(
      'RangeError: Invalid time value'
    );
    expect(crashHeadline(new Error(''))).toBe('Error');
    expect(crashHeadline('a thrown string')).toBe('a thrown string');
  });

  it('does not repeat the headline that a V8 stack starts with', () => {
    const crash = {
      error: errorWithStack(
        'TypeError: x is undefined\n    at ImagesTable (images-table.tsx:12:5)'
      ),
      componentStack,
      place: { kind: 'page', page: 'Images' } as const,
    };

    expect(crashStack(crash)).toBe(
      [
        'TypeError: x is undefined',
        'at ImagesTable (images-table.tsx:12:5)',
        'Component stack:\nat ImagesTable\n    at ImagesPage',
      ].join('\n\n')
    );
  });

  it('keeps a WebKit stack, which has no headline', () => {
    const crash = {
      error: errorWithStack(
        'ImagesTable@http://localhost/images-table.tsx:12:5'
      ),
      componentStack: '',
      place: { kind: 'app' } as const,
    };

    expect(crashStack(crash)).toBe(
      'TypeError: x is undefined\n\nImagesTable@http://localhost/images-table.tsx:12:5'
    );
  });

  it('starts the copied text with the version and where it happened', () => {
    const crash = {
      error: 'boom',
      componentStack: '',
      place: { kind: 'app' } as const,
    };

    expect(crashReportText(crash, '0.1.11')).toBe(
      'Nookat 0.1.11, app window\n\nboom'
    );
  });
});
