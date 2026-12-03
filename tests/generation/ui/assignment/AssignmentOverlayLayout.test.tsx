// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssignmentOverlay, PlanToolbar, ViewTile, type AssignmentItem, type AssignmentOverlayProps } from '../../../../src/generation';
import { dataTransfer } from '../custom/setupHarness';

afterEach(cleanup);

const items: AssignmentItem[] = [
  { id: 0, name: 'Alpha', thumb: <span data-testid="alpha-thumb" /> },
  { id: 1, name: 'Beta', thumb: <span />, onRemove: vi.fn() },
  { id: 2, name: 'Gamma', thumb: <span /> },
];

function show(overrides: Partial<AssignmentOverlayProps> = {}) {
  const props: AssignmentOverlayProps = {
    labels: { region: 'Setup', row: 'Things', emptyDrop: 'Drop a thing here' },
    items,
    header: <span data-testid="head" />,
    rowLead: <button type="button">Lead action</button>,
    rowExtra: <span data-testid="extra" />,
    cards: [{ itemIds: [0], settings: <span />, preview: null },{ itemIds: [1], settings: <span />, preview: (frame) => <div data-testid="canvas">{frame(1, <img alt="" />)}</div> }],
    maxCards: 3,
    canRemoveCard: () => true,
    reorderable: false,
    toolbar: <span data-testid="tools" />,
    problem: null,
    onAssign: vi.fn(),
    onUnassign: vi.fn(),
    onReorder: vi.fn(),
    onAddCard: vi.fn(),
    onRemoveCard: vi.fn(),
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<AssignmentOverlay {...props} />);
  return props;
}
const strip = () => screen.getByRole('group', { name: 'Things' });
const card = (n: number) => screen.getByRole('group', { name: `Image ${n}` });

describe('custom R53 two columns', () => {
  it('custom R53 the strip holds header, items and settings; the main area holds the cards and the footer', () => {
    show();
    const side = screen.getByTestId('setup-side');
    const main = screen.getByTestId('setup-main');
    for (const inside of [screen.getByTestId('head'), strip(), screen.getByTestId('tools')]) expect(side.contains(inside)).toBe(true);
    for (const inside of [screen.getByTestId('sheet-grid'), screen.getByRole('button', { name: 'Confirm' }), screen.getByRole('button', { name: 'Cancel' })]) expect(main.contains(inside)).toBe(true);
    expect(screen.getByTestId('head').compareDocumentPosition(strip()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip().compareDocumentPosition(screen.getByTestId('tools')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('custom R53 the lead action comes before the items and the extra after them', () => {
    show();
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const alpha = within(strip()).getByRole('button', { name: 'Alpha' });
    expect(follows(within(strip()).getByRole('button', { name: 'Lead action' }), alpha)).toBe(true);
    expect(follows(alpha, screen.getByTestId('extra'))).toBe(true);
  });

  it('custom R53 the toolbar has a Settings heading with Save setup ahead of the preset and Sync settings', () => {
    render(<PlanToolbar presets={[]} activePreset="custom" chosenSetup={null} presetsEnabled={false} savedSetups={[]} syncSettings namePlaceholder="x" onSyncSettingsChange={vi.fn()} onPreset={vi.fn()} onLoad={vi.fn()} onDelete={vi.fn()} onSave={vi.fn()} />);
    const heading = screen.getByRole('heading', { name: 'Settings' });
    const save = screen.getByRole('button', { name: 'Save setup' });
    expect(heading.parentElement!.contains(save)).toBe(true);
    expect(save.compareDocumentPosition(screen.getByRole('combobox', { name: 'Layout preset' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('custom R53 the strip is a share of the panel and its items scroll on their own', () => {
    const css = readFileSync('src/generation/ui/assignment/SetupStrip.css', 'utf8');
    expect(css).toMatch(/\.setup-side\s*\{[^}]*flex:\s*0 0 max\(13rem, 20%\)/);
    expect(css).toMatch(/\.setup-snapshots\s*\{[^}]*overflow-y:\s*auto/);
  });

  it('custom R53 the items are one per line, each as wide as the strip', () => {
    const css = readFileSync('src/generation/ui/assignment/SetupStrip.css', 'utf8');
    expect(css).toMatch(/\.setup-snapshots\s*\{[^}]*flex-direction:\s*column;[^}]*align-items:\s*stretch/);
    expect(css).not.toMatch(/grid-template-columns/);
    expect(css).not.toMatch(/\.setup-snapshots__item\s*\{[^}]*[^-]width:/);
  });
});

describe('custom R53 borders, corners and the preview hint', () => {
  const read = (file: string) => readFileSync(`src/generation/ui/${file}`, 'utf8');

  it('custom R53 the panel and the settings popover have a thin gold border', () => {
    expect(read('assignment/AssignmentOverlay.css')).toMatch(/\.setup-overlay__panel\s*\{[^}]*border:\s*1px solid var\(--gold\)/);
    expect(read('assignment/SettingsPopover.css')).toMatch(/\.setup-settings__panel\s*\{[^}]*border:\s*1px solid var\(--gold\)/);
  });

  it('custom R53 thumbnails have rounded corners', () => {
    const css = read('assignment/AssignmentOverlay.css');
    expect(css).toMatch(/\.setup-thumb-slot\s*\{[^}]*border-radius:\s*var\(--radius-control\)/);
    expect(css).toMatch(/\.setup-thumb\s*\{[^}]*border-radius:\s*var\(--radius-control\)/);
  });

  it('custom R53 R51 the preview hint says nothing is generated', () => {
    expect(read('custom/AuxSheetCard.tsx')).toContain("'Shows a preview of the close-up views the aux image would be made of. Showing this preview does not generate anything.'");
  });
});

describe('custom R54 pictures carry their name and marks', () => {
  it('custom R54 a strip item on an image has Unassign, a removable one has Remove, with no click needed first', () => {
    const props = show();
    const row = within(strip());
    fireEvent.click(row.getByRole('button', { name: 'Unassign Alpha' }));
    expect(props.onUnassign).toHaveBeenCalledWith(0);
    expect(row.queryByRole('button', { name: 'Unassign Gamma' })).toBeNull();
    expect(row.queryByRole('button', { name: 'Remove Alpha' })).toBeNull();
    fireEvent.click(row.getByRole('button', { name: 'Remove Beta' }));
    expect(items[1]!.onRemove).toHaveBeenCalled();
  });

  it('custom R54 a pinned item has no Unassign', () => {
    show({ items: [{ ...items[0]!, pinned: true }, items[1]!, items[2]!] });
    expect(screen.queryByRole('button', { name: 'Unassign Alpha' })).toBeNull();
  });

  it('custom R54 a card has no thumbnail row; its preview pictures carry caption and remove mark', () => {
    const props = show();
    expect(document.querySelector('.setup-card__cameras')).toBeNull();
    const canvas = within(card(2)).getByTestId('canvas');
    expect(within(canvas).getByText('Beta')).toBeTruthy();
    fireEvent.click(within(canvas).getByRole('button', { name: 'Remove Beta from image 2' }));
    expect(props.onUnassign).toHaveBeenCalledWith(1);
  });

  it('custom R54 a card whose preview cannot be drawn shows its items in the drop area with the same marks', () => {
    show();
    const drop = within(card(1)).getByTestId('canvas-box');
    expect(within(drop).getByTestId('alpha-thumb')).toBeTruthy();
    expect(within(drop).getByRole('button', { name: 'Remove Alpha from image 1' })).toBeTruthy();
  });

  it('custom R54 a picture on a card is dragged to another card as the thumbnail was', () => {
    const props = show();
    const transfer = dataTransfer();
    fireEvent.dragStart(within(card(2)).getByText('Beta').parentElement!, { dataTransfer: transfer });
    fireEvent.drop(card(1), { dataTransfer: transfer });
    expect(props.onAssign).toHaveBeenCalledWith(1, 0);
  });

  it('custom R54 a pinned view has no mark and is not dragged; a caption can be left out', () => {
    const drag = vi.fn();
    const { rerender } = render(<ViewTile item={{ ...items[0]!, pinned: true }} imageNumber={1} onRemove={vi.fn()} onDragStart={drag}><img alt="" /></ViewTile>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Alpha').parentElement!.getAttribute('draggable')).toBe('false');
    rerender(<ViewTile item={items[2]!} imageNumber={1} caption={false} onRemove={vi.fn()} onDragStart={drag}><img alt="" /></ViewTile>);
    expect(screen.queryByText('Gamma')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Gamma from image 1' })).toBeTruthy();
  });

  it.each([
    ['src/generation/ui/assignment/SetupStrip.css', /\.setup-snapshots__frame\s*\{[^}]*container-type:\s*inline-size/],
    ['src/generation/ui/assignment/ViewTile.css', /\.setup-view\s*\{[^}]*container-type:\s*inline-size/],
    ['src/app/customCameras/CameraPlacement.css', /\.camera-placement__taken li\s*\{[^}]*container-type:\s*inline-size/],
  ])('custom R54 marks grow with their picture (%s)', (file, container) => {
    const css = readFileSync(file, 'utf8');
    expect(css).toMatch(container);
    expect(css).toMatch(/\.ui-icon-button\[data-compact\]\s*\{\s*width:\s*clamp\(1\.75rem, 18cqi, 3rem\);\s*height:\s*clamp\(1\.75rem, 18cqi, 3rem\);/);
    expect(css).toMatch(/\.ui-icon-button\[data-compact\] \.ui-icon\s*\{\s*width:\s*60%;\s*height:\s*60%;/);
  });

  it('custom R54 captions and marks show on hover or focus', () => {
    const css = readFileSync('src/generation/ui/assignment/ViewTile.css', 'utf8');
    expect(css).toMatch(/\.setup-view__caption\s*\{[^}]*opacity:\s*0/);
    expect(css).toMatch(/\.setup-view:hover \.setup-view__caption/);
    expect(css).toMatch(/\.setup-view:focus-within \.setup-view__caption/);
  });
});
