import { Injectable } from '@nestjs/common';
import { EmpresasRepository } from './empresas.repository';
import { CreateEmpresaDto } from './dto/create-empresa.dto';

@Injectable()
export class EmpresasService {
  constructor(private readonly empresasRepository: EmpresasRepository) {}

  create(dto: CreateEmpresaDto) {
    return this.empresasRepository.create(dto);
  }

  findAll() {
    return this.empresasRepository.findAll();
  }

  findOne(id: number) {
    return this.empresasRepository.findById(id);
  }
}
