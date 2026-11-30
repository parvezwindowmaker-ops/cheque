import { scaledSize } from './crop';

describe('scaledSize', () => {
  it('shrinks a large picture so its long edge is the limit', () => {
    expect(scaledSize(4000, 1800, 2000)).toEqual({ w: 2000, h: 900 });
    expect(scaledSize(900, 3000, 2000)).toEqual({ w: 600, h: 2000 });
  });

  it('leaves a small picture alone', () => {
    expect(scaledSize(800, 400, 2000)).toEqual({ w: 800, h: 400 });
  });
});
