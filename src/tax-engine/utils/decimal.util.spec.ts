import { aplicarAliquota, aplicarReducao, arredondarFinal, dec, Decimal, intermediario, paraTexto, ratear, somar, ValorDecimalInvalidoError } from './decimal.util';

describe('decimal.util', () => {
  describe('dec', () => {
    it('aceita texto, número e Decimal sem perder precisão', () => {
      expect(dec('0.1').plus(dec('0.2')).toString()).toBe('0.3'); // em float seria 0.30000000000000004
      expect(dec(0.1).plus(0.2).toString()).toBe('0.3');
      expect(dec(new Decimal('12.345678')).toString()).toBe('12.345678');
    });

    it('vazio/nulo usa o padrão', () => {
      expect(dec(undefined).toString()).toBe('0');
      expect(dec(null, 5).toString()).toBe('5');
      expect(dec('', '7.5').toString()).toBe('7.5');
    });

    it('rejeita valor inválido em vez de virar zero', () => {
      expect(() => dec('abc', 0, 'valorUnitario')).toThrow(ValorDecimalInvalidoError);
      expect(() => dec(NaN)).toThrow(ValorDecimalInvalidoError);
      expect(() => dec(Infinity)).toThrow(ValorDecimalInvalidoError);
    });
  });

  describe('arredondarFinal', () => {
    it('bancário/ABNT: meio vai para o par', () => {
      expect(arredondarFinal(dec('0.125')).toString()).toBe('0.12');
      expect(arredondarFinal(dec('0.135')).toString()).toBe('0.14');
      expect(arredondarFinal(dec('2.5'), 0).toString()).toBe('2');
      expect(arredondarFinal(dec('3.5'), 0).toString()).toBe('4');
    });

    it('acima ou abaixo do meio arredonda normalmente', () => {
      expect(arredondarFinal(dec('0.12501')).toString()).toBe('0.13');
      expect(arredondarFinal(dec('0.12499')).toString()).toBe('0.12');
    });

    it('modo MEIO_ACIMA disponível quando a norma exigir', () => {
      expect(arredondarFinal(dec('0.125'), 2, 'MEIO_ACIMA').toString()).toBe('0.13');
    });

    it('usa o mesmo critério para negativos (devoluções)', () => {
      expect(arredondarFinal(dec('-0.125')).toString()).toBe('-0.12');
    });
  });

  describe('intermediário', () => {
    it('mantém 6 casas', () => {
      expect(intermediario(dec('1.23456789')).toString()).toBe('1.234568');
    });
  });

  describe('aplicarAliquota / aplicarReducao', () => {
    it('calcula base × alíquota com 6 casas', () => {
      expect(aplicarAliquota(dec('1000'), dec('18')).toString()).toBe('180');
      expect(aplicarAliquota(dec('333.33'), dec('0.9')).toString()).toBe('2.99997');
    });

    it('redução de 30%, 60% e 100%', () => {
      expect(aplicarReducao(dec('100'), dec('30')).toString()).toBe('70');
      expect(aplicarReducao(dec('100'), dec('60')).toString()).toBe('40');
      expect(aplicarReducao(dec('100'), dec('100')).toString()).toBe('0');
    });

    it('limita a redução entre 0 e 100', () => {
      expect(aplicarReducao(dec('100'), dec('150')).toString()).toBe('0');
      expect(aplicarReducao(dec('100'), dec('-10')).toString()).toBe('100');
    });
  });

  describe('ratear', () => {
    it('a soma das partes é exatamente o total (sem sobra de centavo)', () => {
      const partes = ratear(dec('100'), [dec(1), dec(1), dec(1)]);
      expect(partes.map((p) => p.toString())).toEqual(['33.34', '33.33', '33.33']);
      expect(somar(partes).toString()).toBe('100');
    });

    it('rateia proporcionalmente aos pesos', () => {
      const partes = ratear(dec('10'), [dec(100), dec(300)]);
      expect(partes.map((p) => p.toString())).toEqual(['2.5', '7.5']);
    });

    it('pesos zerados dividem igualmente', () => {
      const partes = ratear(dec('10'), [dec(0), dec(0)]);
      expect(somar(partes).toString()).toBe('10');
    });

    it('lista vazia devolve vazio', () => {
      expect(ratear(dec('10'), [])).toEqual([]);
    });
  });

  it('paraTexto fixa a escala', () => {
    expect(paraTexto(dec('1234.5'), 2)).toBe('1234.50');
    expect(paraTexto(dec('0.000001'), 6)).toBe('0.000001');
  });

  it('não altera a configuração global do decimal.js (usado pelo Prisma)', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Global = require('decimal.js');
    expect(Global.precision).toBe(20);
  });
});
