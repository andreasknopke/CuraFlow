import { describe, expect, it } from 'vitest';

import {
  resolveAbsenceColor,
  resolveRoleColor,
  resolveWorkplaceColor,
  type ColorRows,
} from '@/utils/scheduleColors';

const row = (name: string, category: string, bg: string, text: string) => ({
  name,
  category,
  bg_color: bg,
  text_color: text,
});

describe('resolveRoleColor', () => {
  it('uses a configured role colour', () => {
    const rows: ColorRows = [row('Oberarzt', 'role', '#123456', '#ffffff')];

    expect(resolveRoleColor('Oberarzt', rows)).toEqual({ bg: '#123456', text: '#ffffff' });
  });

  it('falls back to the built-in role palette', () => {
    const color = resolveRoleColor('Chefarzt', []);

    expect(color.bg).toBe('#fee2e2');
    expect(color.text).toBe('#991b1b');
  });

  it('returns the neutral grey for an unknown or missing role', () => {
    expect(resolveRoleColor('Unbekannt', [])).toEqual({ bg: '#f3f4f6', text: '#1f2937' });
    expect(resolveRoleColor(null, [])).toEqual({ bg: '#f3f4f6', text: '#1f2937' });
    expect(resolveRoleColor(undefined, [])).toEqual({ bg: '#f3f4f6', text: '#1f2937' });
  });

  it('ignores rows from another colour category', () => {
    const rows: ColorRows = [row('Oberarzt', 'position', '#123456', '#ffffff')];

    expect(resolveRoleColor('Oberarzt', rows).bg).toBe('#dbeafe');
  });

  it('ignores a half-configured row', () => {
    const rows: ColorRows = [{ name: 'Oberarzt', category: 'role', bg_color: '#123456', text_color: null }];

    expect(resolveRoleColor('Oberarzt', rows).bg).toBe('#dbeafe');
  });
});

describe('resolveWorkplaceColor', () => {
  const service = { name: 'Röntgen Früh', category: 'Dienste' };

  it('returns null so the view keeps its own styling when nothing is configured', () => {
    expect(resolveWorkplaceColor('Röntgen Früh', service, [])).toBeNull();
  });

  it('prefers the workplace colour over the category colour', () => {
    const rows: ColorRows = [
      row('Dienste', 'section', '#000001', '#ffffff'),
      row('Röntgen Früh', 'position', '#000002', '#ffffff'),
    ];

    expect(resolveWorkplaceColor('Röntgen Früh', service, rows)).toEqual({ bg: '#000002', text: '#ffffff' });
  });

  it('falls back to the category colour', () => {
    const rows: ColorRows = [row('Dienste', 'section', '#0000ff', '#ffffff')];

    expect(resolveWorkplaceColor('Röntgen Früh', service, rows)).toEqual({ bg: '#0000ff', text: '#ffffff' });
  });

  it('uses the rotation colour for rotation workplaces', () => {
    const rotation = { name: 'CT Rotation', category: 'Rotationen' };
    const rows: ColorRows = [
      row('Rotationen', 'section', '#00ff00', '#ffffff'),
      row('CT Rotation', 'rotation', '#ff0000', '#ffffff'),
    ];

    expect(resolveWorkplaceColor('CT Rotation', rotation, rows)).toEqual({ bg: '#ff0000', text: '#ffffff' });
  });

  it('falls back to the rotation palette when only the rotation category is configured', () => {
    const rotation = { name: 'CT Rotation', category: 'Rotationen' };
    const rows: ColorRows = [row('Rotationen', 'section', '#00ff00', '#ffffff')];

    // A configured rotation row without colours keeps the palette default.
    const rowsWithEmptyRotation: ColorRows = [
      ...rows,
      { name: 'CT Rotation', category: 'rotation', bg_color: null, text_color: null },
    ];

    const color = resolveWorkplaceColor('CT Rotation', rotation, rowsWithEmptyRotation, 0);
    expect(color).toEqual({ bg: '#3b82f6', text: '#ffffff' });
  });

  it('does not apply a rotation colour to a non-rotation workplace', () => {
    const rows: ColorRows = [row('Röntgen Früh', 'rotation', '#ff0000', '#ffffff')];

    expect(resolveWorkplaceColor('Röntgen Früh', service, rows)).toBeNull();
  });

  it('returns null for an unknown workplace', () => {
    expect(resolveWorkplaceColor('Gelöscht', undefined, [row('Dienste', 'section', '#0000ff', '#ffffff')])).toBeNull();
  });
});

describe('resolveAbsenceColor', () => {
  it('uses the configured absence colour', () => {
    const rows: ColorRows = [row('Urlaub', 'absence', '#00ff00', '#ffffff')];

    expect(resolveAbsenceColor('Urlaub', rows)).toEqual({ bg: '#00ff00', text: '#ffffff' });
  });

  it('returns null when the absence has no colour of its own', () => {
    expect(resolveAbsenceColor('Urlaub', [])).toBeNull();
  });

  it('ignores a workplace colour that happens to share the name', () => {
    const rows: ColorRows = [row('Urlaub', 'position', '#ff0000', '#ffffff')];

    expect(resolveAbsenceColor('Urlaub', rows)).toBeNull();
  });
});
