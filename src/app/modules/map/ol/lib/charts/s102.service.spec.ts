import { describe, expect, it } from 'vitest';

import {
  contourPieces,
  datasetsInPanes,
  datasetsInViews,
  drawnUpToScale,
  depthSettingsKey,
  type DepthSettings,
  type S102DatasetEntry
} from './s102.service';

const dataset = (
  name: string,
  bounds: [number, number, number, number]
): S102DatasetEntry => ({ name, bounds, file: `datasets/${name}.h5` });

const settings: DepthSettings = {
  shallowDepth: 2,
  safetyDepth: 3,
  deepDepth: 6,
  colors: 4,
  waterLevelAdjustment: true
};

describe('S-102 datasets', () => {
  const quebec = dataset('quebec', [-71.16, 46.83, -71.14, 46.84]);
  const fiji = dataset('fiji', [178, -18, 179.5, -17]);

  it('takes the datasets reaching into any view', () => {
    const near = [-71.2, 46.8, -71.15, 46.9];
    const far = [10, 50, 11, 51];
    expect(datasetsInViews([quebec, fiji], [far])).toEqual([]);
    expect(datasetsInViews([quebec, fiji], [far, near])).toEqual([quebec]);
  });

  it('finds a dataset in a view across the antimeridian', () => {
    expect(datasetsInViews([fiji], [[-182, -18, -175, -16]])).toEqual([fiji]);
  });
});

describe('S-102 datasets by scale', () => {
  const scaled = (
    name: string,
    bounds: [number, number, number, number],
    minimumDisplayScale: number,
    maximumDisplayScale: number
  ): S102DatasetEntry => ({
    ...dataset(name, bounds),
    minimumDisplayScale,
    maximumDisplayScale
  });
  const overview = scaled('overview', [166, -23, 167, -22], 1500000, 90000);
  const west = scaled('west', [166, -23, 166.5, -22.5], 90000, 4000);
  const east = scaled('east', [166.5, -23, 167, -22.5], 90000, 4000);
  const all = [overview, west, east];
  const view = [166.1, -22.9, 166.3, -22.7];

  it('takes the overview alone while the view is too far out for the detail', () => {
    expect(datasetsInPanes(all, [{ extent: view, scale: 500000 }])).toEqual([
      overview
    ]);
  });

  it('takes the detail in view over the overview once zoomed in', () => {
    expect(datasetsInPanes(all, [{ extent: view, scale: 20000 }])).toEqual([
      overview,
      west
    ]);
  });

  it('takes what any pane draws', () => {
    const eastView = [166.6, -22.9, 166.8, -22.7];
    expect(
      datasetsInPanes(all, [
        { extent: view, scale: 500000 },
        { extent: eastView, scale: 20000 }
      ])
    ).toEqual([overview, east]);
  });

  it('falls back to the smallest scale however far out the view is', () => {
    expect(datasetsInPanes(all, [{ extent: view, scale: 9000000 }])).toEqual([
      overview
    ]);
    expect(drawnUpToScale(overview, all)).toBeUndefined();
    expect(drawnUpToScale(west, all)).toBe(90000);
  });

  it('cuts a contour where it passes under a dataset of larger scale', () => {
    const pieces = contourPieces(
      [
        [166.4, -22.6],
        [166.45, -22.6],
        [166.55, -22.6],
        [166.6, -22.6]
      ],
      [west]
    );
    expect(pieces).toEqual([
      {
        line: [
          [166.4, -22.6],
          [166.45, -22.6]
        ],
        under: [west]
      },
      {
        line: [
          [166.45, -22.6],
          [166.55, -22.6],
          [166.6, -22.6]
        ],
        under: []
      }
    ]);
  });
});

describe('S-102 depth settings', () => {
  it('draws again only when a setting the drawing uses changes', () => {
    const key = depthSettingsKey(settings);
    expect(depthSettingsKey({ ...settings })).toBe(key);
    expect(depthSettingsKey({ ...settings, safetyDepth: 5 })).not.toBe(key);
    expect(depthSettingsKey({ ...settings, colors: 2 })).not.toBe(key);
  });
});
