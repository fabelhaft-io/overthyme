import { describe, expect, it } from 'vitest';
import { moveFile } from './FileOrder.tsx';

describe('moveFile', () => {
  it('moves a file to another position', () => {
    expect(moveFile([10, 11, 12, 13], 0, 2)).toEqual([11, 12, 10, 13]);
    expect(moveFile([10, 11, 12, 13], 3, 0)).toEqual([13, 10, 11, 12]);
    expect(moveFile([10, 11, 12, 13], 1, 1)).toEqual([10, 11, 12, 13]);
  });

  it('keeps positions in range', () => {
    expect(moveFile([10, 11, 12], 0, 9)).toEqual([11, 12, 10]);
    expect(moveFile([10, 11, 12], 2, -4)).toEqual([12, 10, 11]);
    expect(moveFile([10, 11, 12], 5, 0)).toEqual([10, 11, 12]);
  });
});
