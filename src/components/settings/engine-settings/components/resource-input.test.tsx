import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ResourceInput } from './resource-input';

function ControlledResourceInput({ initial }: { initial: number }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="cpu">CPU cores</label>
      <p id="cpu-hint">Up to 12 on this Mac</p>
      <ResourceInput
        id="cpu"
        describedBy="cpu-hint"
        value={value}
        min={1}
        max={12}
        onChange={setValue}
      />
      <output aria-label="committed">{value}</output>
    </>
  );
}

describe('ResourceInput', () => {
  it('is described by the hint the settings row gives it', () => {
    render(<ControlledResourceInput initial={8} />);

    expect(
      screen.getByRole('spinbutton', { name: 'CPU cores' })
    ).toHaveAccessibleDescription('Up to 12 on this Mac');
  });

  it('lets the user clear the field and type a new value', async () => {
    const user = userEvent.setup();
    render(<ControlledResourceInput initial={8} />);
    const input = screen.getByLabelText('CPU cores');

    await user.clear(input);
    await user.type(input, '4');

    expect(input).toHaveValue(4);
    expect(screen.getByLabelText('committed')).toHaveTextContent('4');
  });

  it('brings an out of range value back into range when the field loses focus', async () => {
    const user = userEvent.setup();
    render(<ControlledResourceInput initial={8} />);
    const input = screen.getByLabelText('CPU cores');

    await user.clear(input);
    await user.type(input, '64');
    await user.tab();

    expect(input).toHaveValue(12);
    expect(screen.getByLabelText('committed')).toHaveTextContent('12');
  });

  it('restores the last value when the field is left empty', async () => {
    const user = userEvent.setup();
    render(<ControlledResourceInput initial={8} />);
    const input = screen.getByLabelText('CPU cores');

    await user.clear(input);
    await user.tab();

    expect(input).toHaveValue(8);
  });
});
