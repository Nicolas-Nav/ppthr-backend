import { IsInt, IsPositive } from 'class-validator';

// El admin invita a una empresa (ya convertida en ClienteSuite). El correo y el
// nombre se toman del ClienteSuite; acá solo llega su id.
export class InvitarUsuarioDto {
  @IsInt()
  @IsPositive()
  clienteSuiteId!: number;
}
