/**
 * Carga inicial (opcional, NÃO roda sozinha) das regras que o usuário informou nos prompts do Tax Engine.
 * Tudo entra como PENDENTE: confira com a legislação antes de usar em produção.
 * Uso:  npx ts-node prisma/seed-tax-engine.ts
 * ICMS, ST, IPI, ISS, alíquotas de referência e cClassTrib NÃO são carregados: cadastre-os (ver README do tax-engine).
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const FONTE = 'Informado no prompt do projeto; conferir na legislação';
const inicio = new Date('2000-01-01T00:00:00Z');

async function pisCofins(regime: string, pis: string, cofins: string, lei: string): Promise<void> {
  const ja = await prisma.regraPisCofins.findFirst({ where: { regime, ncmPrefixo: '', cstPis: '', cstCofins: '', vigenciaInicio: inicio } });
  if (ja) return;
  await prisma.regraPisCofins.create({
    data: { regime, aliquotaPis: pis, aliquotaCofins: cofins, descricao: `Regra geral ${regime}. ${FONTE}`, baseLegal: lei, vigenciaInicio: inicio },
  });
}

type RetencaoSeed = { tributo: string; descricao: string; aliquota: string; aliquotaReduzida?: string; valorMinimoDispensa?: string; baseDispensa?: string; fatoGerador: string; bloqueiaSePrestadorSimples?: boolean; bloqueiaSeTomadorSimples?: boolean; exigeCessaoMaoDeObra?: boolean; permiteDeducaoMateriais?: boolean; baseLegal: string; vigenciaFim?: Date };

async function retencao(r: RetencaoSeed): Promise<void> {
  const ja = await prisma.regraRetencao.findFirst({ where: { tributo: r.tributo, codigoServicoPrefixo: '', nbsPrefixo: '', vigenciaInicio: inicio } });
  if (ja) return;
  await prisma.regraRetencao.create({ data: { ...r, descricao: `${r.descricao}. ${FONTE}`, vigenciaInicio: inicio } });
}

async function main(): Promise<void> {
  await pisCofins('CUMULATIVO', '0.65', '3.00', 'Lei 9.718/1998');
  await pisCofins('NAO_CUMULATIVO', '1.65', '7.60', 'Leis 10.637/2002 e 10.833/2003');

  await retencao({ tributo: 'IRRF', descricao: 'IRRF sobre serviços (1,5%; para 1,0% cadastre regra por código de serviço)', aliquota: '1.5', valorMinimoDispensa: '10.00', baseDispensa: 'VALOR_RETIDO', fatoGerador: 'PAGAMENTO', bloqueiaSePrestadorSimples: true, baseLegal: 'RIR/2018, art. 714; Lei 9.430/1996, art. 67; IN RFB 765/2007' });
  const fimPisCofins = new Date('2026-12-31T00:00:00Z');
  const csrf = { valorMinimoDispensa: '10.00', baseDispensa: 'VALOR_PAGAMENTO', fatoGerador: 'PAGAMENTO', bloqueiaSePrestadorSimples: true, bloqueiaSeTomadorSimples: true, baseLegal: 'Lei 10.833/2003, arts. 30 e 31' };
  await retencao({ ...csrf, tributo: 'CSRF_PIS', descricao: 'CSRF - PIS 0,65%', aliquota: '0.65', vigenciaFim: fimPisCofins });
  await retencao({ ...csrf, tributo: 'CSRF_COFINS', descricao: 'CSRF - COFINS 3,00%', aliquota: '3.00', vigenciaFim: fimPisCofins });
  await retencao({ ...csrf, tributo: 'CSRF_CSLL', descricao: 'CSRF - CSLL 1,00%', aliquota: '1.00' });
  await retencao({ tributo: 'INSS', descricao: 'INSS 11% (3,5% para prestador na CPRB), cessão de mão de obra/empreitada', aliquota: '11', aliquotaReduzida: '3.5', fatoGerador: 'EMISSAO', exigeCessaoMaoDeObra: true, permiteDeducaoMateriais: true, baseLegal: 'Lei 8.212/1991, art. 31; IN RFB 2.110/2022' });
  console.log('Regras do Tax Engine carregadas (status PENDENTE).');
}

main().finally(() => prisma.$disconnect());
