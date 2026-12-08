import {
  Entity,
  Column,
  CreateDateColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';

//! valores por defecto de los parámetros de la app: son los que estaban fijos en el código
//! (penalties.service) y en BALANCE_EXPIRATION_DAYS. Se usan también si la tabla está vacía
export const DEFAULT_PURCHASE_ATTEMPTS = 4;
export const DEFAULT_PURCHASE_LOCK_MINUTES = 15;
export const DEFAULT_WALLET_VALIDITY_DAYS = 90;

@Entity('Settings')
export class Setting {
  @PrimaryGeneratedColumn()
  id: number;

  /* @Column({ type: 'decimal', precision: 10, scale: 2 })
  commission: string; */

  @Column({ type: 'text', default: null })
  terminos_y_condiciones: string;

  @Column({ type: 'text', default: null })
  politicas_de_privacidad: string;

  //? ============================================================================================== */
  //?                                  Parámetros de la app                                          */
  //? ============================================================================================== */

  //! celular de "Contáctanos" de la app
  @Column({ type: 'text', nullable: true })
  contact_phone?: string | null;

  //! reservas sin pagar permitidas (dentro de la ventana de 1 h) antes de bloquear al cliente
  @Column({ type: 'int', default: DEFAULT_PURCHASE_ATTEMPTS })
  purchase_attempts: number;

  //! minutos de bloqueo al agotar los intentos
  @Column({ type: 'int', default: DEFAULT_PURCHASE_LOCK_MINUTES })
  purchase_lock_minutes: number;

  //! días de vigencia de cada carga a la billetera. Solo afecta a las cargas nuevas: las que ya
  //! existen conservan su expiresAt
  @Column({ type: 'int', default: DEFAULT_WALLET_VALIDITY_DAYS })
  wallet_validity_days: number;

  //! fecha de la última actualización de cada campo (el panel la muestra fila por fila).
  //! Un campo que nunca se actualizó no aparece
  @Column({ type: 'jsonb', default: () => "'{}'" })
  updatedFields: Record<string, string>;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  createdAt: Date;
}
