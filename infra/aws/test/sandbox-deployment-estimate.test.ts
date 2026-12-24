import { main } from '../bin/sandbox-deployment-estimate';

describe('sandbox deployment planning estimate', () => {
  beforeEach(() => {
    jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    jest.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports the default scenario as an incomplete estimate', () => {
    expect(main([])).toBe(0);
    expect(process.stdout.write).toHaveBeenCalledWith(
      expect.stringContaining('total $37.312900'),
    );
    expect(process.stdout.write).toHaveBeenCalledWith(
      expect.stringContaining('not a complete bill, spending cap, or deployment authorization'),
    );
  });

  it('stops at $50 and rejects invalid input', () => {
    expect(main(['--monthly-usage-usd', '15.085999'])).toBe(0);
    expect(main(['--monthly-usage-usd', '15.086'])).toBe(1);
    expect(process.stderr.write).toHaveBeenCalledWith(expect.stringContaining('handoff stopped'));
    expect(() => main(['--monthly-usage-usd', 'bad'])).toThrow('USD amount');
    expect(() => main(['--unknown'])).toThrow('Usage');
  });
});
