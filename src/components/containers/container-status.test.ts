import { describe, expect, it } from 'vitest';
import { aContainer } from '../../tests/containers';
import { containerStatus, groupStatus } from './container-status';
import { ContainerState } from './container-types';

const { Running, Exited, Created, Paused, Restarting, Dead, Stopping } =
  ContainerState;

describe('containerStatus', () => {
  it.each([
    [Running, 'running', 'Running'],
    [Paused, 'paused', 'Paused'],
    [Restarting, 'transitioning', 'Restarting'],
    [Stopping, 'transitioning', 'Stopping'],
    [ContainerState.Removing, 'transitioning', 'Removing'],
    [Created, 'stopped', 'Created'],
    [Exited, 'stopped', 'Exited'],
    [Dead, 'error', 'Dead'],
  ])('shows %s as %s with the label %s', (state, tone, label) => {
    expect(containerStatus(state)).toEqual({ tone, label });
  });

  it('shows a container without a known state as unknown', () => {
    expect(containerStatus(undefined)).toEqual({
      tone: 'stopped',
      label: 'Unknown',
    });
    expect(containerStatus('migrating' as ContainerState)).toEqual({
      tone: 'stopped',
      label: 'Unknown',
    });
  });
});

describe('groupStatus', () => {
  it('names the shared state of a group whose containers all agree', () => {
    expect(
      groupStatus([aContainer('web', Running), aContainer('db', Running)])
    ).toEqual({ tone: 'running', label: 'Running', breakdown: '2 running' });
  });

  it('counts the running containers of a mixed group and marks the other state', () => {
    expect(
      groupStatus([
        aContainer('web', Running),
        aContainer('db', Running),
        aContainer('worker', Exited),
      ])
    ).toEqual({
      tone: 'running',
      mixedWith: 'stopped',
      label: '2/3 running',
      breakdown: '2 running, 1 exited',
    });
  });

  it('marks the most serious other state next to the running ones', () => {
    expect(
      groupStatus([
        aContainer('web', Running),
        aContainer('worker', Exited),
        aContainer('cache', Dead),
      ])
    ).toMatchObject({ tone: 'running', mixedWith: 'error' });
  });

  it('leads with the most serious state when nothing runs', () => {
    expect(
      groupStatus([
        aContainer('web', Exited),
        aContainer('db', Paused),
        aContainer('worker', Restarting),
      ])
    ).toEqual({
      tone: 'paused',
      mixedWith: 'transitioning',
      label: '0/3 running',
      breakdown: '1 exited, 1 paused, 1 restarting',
    });
  });

  it('adds no marker when the states differ but look the same', () => {
    expect(
      groupStatus([aContainer('web', Created), aContainer('db', Exited)])
    ).toEqual({
      tone: 'stopped',
      label: '0/2 running',
      breakdown: '1 created, 1 exited',
    });
  });
});
