// Nest framework
import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

// Librerías externas
import { Repository } from 'typeorm';

// DTOs
import { CreatePlaceDto, UpdatePlaceDto } from './dto';

// Entidades
import { Place } from './entities/place.entity';

// Servicios / helpers
import { handleDBExceptions } from 'src/common/helpers/handleDBExceptions';

@Injectable()
export class PlacesService {
  constructor(
    @InjectRepository(Place)
    private readonly placeRepository: Repository<Place>,
  ) {}

  //? ============================================================================================== */
  //?                                        Create                                                  */
  //? ============================================================================================== */

  async create(dto: CreatePlaceDto) {
    await this.assertNameAvailable(dto.name);

    try {
      const newPlace = this.placeRepository.create({ ...dto });
      return await this.placeRepository.save(newPlace);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //? ============================================================================================== */
  //?                                        FindAll                                                 */
  //? ============================================================================================== */

  async findAll() {
    return this.placeRepository.find({});
  }

  //? ============================================================================================== */
  //?                                        FindOne                                                 */
  //? ============================================================================================== */

  async findOne(id: number) {
    const place = await this.placeRepository.findOne({
      where: { id },
    });
    if (!place) throw new NotFoundException('Place not found');
    return place;
  }

  //? ============================================================================================== */
  //?                                         Update                                                 */
  //? ============================================================================================== */

  async update(id: number, dto: UpdatePlaceDto) {
    const place = await this.findOne(id);

    if (dto.name !== undefined) {
      await this.assertNameAvailable(dto.name, place.id);
    }

    try {
      Object.assign(place, dto);
      return await this.placeRepository.save(place);
    } catch (error) {
      handleDBExceptions(error);
    }
  }

  //* ============================================================================================== */

  //! sin repetidos (sin distinguir mayúsculas ni espacios de los bordes): antes "La Paz" y
  //! "la paz" aparecían dos veces en el buscador de ciudades de la app
  private async assertNameAvailable(name: string, excludeId?: number) {
    const qb = this.placeRepository
      .createQueryBuilder('place')
      .where('LOWER(TRIM(place.name)) = LOWER(TRIM(:name))', { name });

    if (excludeId) qb.andWhere('place.id != :excludeId', { excludeId });

    if (await qb.getExists()) {
      throw new ConflictException('A place with this name already exists');
    }
  }
}
