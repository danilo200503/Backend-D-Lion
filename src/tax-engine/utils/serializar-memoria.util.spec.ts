import { MemoriaCalculo } from '../contracts/memoria-calculo.output';
import { dec } from './decimal.util';
import { serializarMemoria } from './serializar-memoria.util';

describe('serializarMemoria', () => {
  const memoria: MemoriaCalculo = {
    versaoMotor: 'teste',
    calculadoEm: '2026-12-05T12:00:00.000Z',
    dataReferencia: '2026-12-05',
    modoCalculo: 'HIBRIDO',
    anoTransicao: 2026,
    arredondamento: 'BANCARIO_ABNT',
    casasValorFinal: 2,
    itens: [
      {
        numeroItem: 1,
        valorBruto: dec('1000'),
        desconto: dec('0'),
        freteRateado: dec('10.5'),
        seguroRateado: dec('0'),
        outrasDespesasRateadas: dec('0'),
        valorTotalItem: dec('1010.5'),
        marcadores: { substituicaoTributaria: false, monofasico: false, exportacao: false, devolucao: false },
        elegivelCashback: false,
        alertas: [],
        linhas: [
          {
            tributo: 'CBS',
            regime: 'REFORMA',
            baseOriginal: dec('1010.5'),
            adicoes: [],
            exclusoes: [{ descricao: 'ICMS na base (teste)', valor: dec('10'), baseLegal: 'PENDENTE' }],
            baseFinal: dec('1000.5'),
            aliquotaNominal: dec('0.9'),
            redutor: { origem: 'CCLASSTRIB', percentual: dec('60'), descricao: 'Redução de 60%' },
            aliquotaEfetiva: dec('0.36'),
            valorIntermediario: dec('3.6018'),
            valorCalculado: dec('3.60'),
            baseLegal: ['PENDENTE'],
            regrasAplicadas: [],
            observacoes: [],
          },
        ],
      },
    ],
    consolidado: {
      totalProdutosServicos: dec('1000'),
      totalDescontos: dec('0'),
      totalFrete: dec('10.5'),
      totalSeguro: dec('0'),
      totalOutrasDespesas: dec('0'),
      porTributo: [{ tributo: 'CBS', regime: 'REFORMA', baseFinal: dec('1000.5'), valorCalculado: dec('3.6') }],
      totalTributosAtuais: dec('0'),
      totalTributosReforma: dec('3.6'),
      totalTributos: dec('3.6'),
      valorTotalDocumento: dec('1010.5'),
    },
    splitPayment: null,
    alertas: [],
    avisoLegal: 'x',
  };

  it('converte todos os decimais para texto com escala fixa', () => {
    const s = serializarMemoria(memoria);
    const linha = s.itens[0].linhas[0];
    expect(linha.baseFinal).toBe('1000.500000');
    expect(linha.aliquotaNominal).toBe('0.9000');
    expect(linha.aliquotaEfetiva).toBe('0.360000');
    expect(linha.valorIntermediario).toBe('3.601800');
    expect(linha.valorCalculado).toBe('3.60');
    expect(linha.redutor?.percentual).toBe('60.0000');
    expect(s.consolidado.valorTotalDocumento).toBe('1010.50');
    expect(s.itens[0].freteRateado).toBe('10.50');
  });

  it('o resultado é JSON puro (sem objetos Decimal)', () => {
    const s = serializarMemoria(memoria);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
