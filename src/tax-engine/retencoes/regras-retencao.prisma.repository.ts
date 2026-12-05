import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { dec } from '../utils/decimal.util';
import { filtroVigencia } from '../utils/vigencia.util';
import { RegraRetencaoRegistro, RegrasRetencaoRepositorio, TributoRetencao } from './retencoes.contratos';

@Injectable()
export class RegrasRetencaoPrismaRepository implements RegrasRetencaoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async regras(data: Date, tributo: Exclude<TributoRetencao, 'ISS'>): Promise<RegraRetencaoRegistro[]> {
    const linhas = await this.prisma.regraRetencao.findMany({ where: { tributo, ...filtroVigencia(data) } });
    return linhas.map((r) => ({
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: r.statusConferencia === 'CONFERIDO' ? 'CONFERIDO' : 'PENDENTE',
      tributo,
      codigoServicoPrefixo: r.codigoServicoPrefixo,
      nbsPrefixo: r.nbsPrefixo,
      descricao: r.descricao,
      aliquota: dec(r.aliquota.toString()),
      aliquotaReduzida: r.aliquotaReduzida ? dec(r.aliquotaReduzida.toString()) : null,
      valorMinimoDispensa: r.valorMinimoDispensa ? dec(r.valorMinimoDispensa.toString()) : null,
      baseDispensa: r.baseDispensa === 'VALOR_PAGAMENTO' ? 'VALOR_PAGAMENTO' : 'VALOR_RETIDO',
      fatoGerador: r.fatoGerador === 'EMISSAO' ? 'EMISSAO' : 'PAGAMENTO',
      bloqueiaSePrestadorSimples: r.bloqueiaSePrestadorSimples,
      bloqueiaSeTomadorSimples: r.bloqueiaSeTomadorSimples,
      exigeCessaoMaoDeObra: r.exigeCessaoMaoDeObra,
      permiteDeducaoMateriais: r.permiteDeducaoMateriais,
    }));
  }
}
