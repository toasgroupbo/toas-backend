import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

type TemplateValue = string | number | boolean | null | undefined;

//! fila del loop de pasajeros (<!-- LOOP START --> ... <!-- LOOP END -->)
interface TemplatePassenger {
  name?: string;
  ci?: string;
  seat?: string;
  deck?: string;
  price?: number | string;
}

@Injectable()
export class TemplateService {
  populateTemplate(
    templateName: string,
    data: Record<string, TemplateValue>,
    passengers?: TemplatePassenger[],
  ): string {
    const templatePath = path.resolve(
      process.cwd(),
      'src/mail/templates',
      `${templateName}.html`,
    );

    let html = fs.readFileSync(templatePath, 'utf8');

    if (passengers?.length) {
      html = this.expandPassengerLoop(html, passengers);
    }

    html = html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key: string) => {
      return this.escapeHtml(data[key]);
    });

    return html;
  }

  private expandPassengerLoop(html: string, passengers: TemplatePassenger[]) {
    //! el comentario tiene que empezar con LOOP START: con "<!--[\s\S]*?LOOP START" el match arrancaba
    //! en el PRIMER comentario del archivo y se comía todo el HTML hasta el loop
    const loopPattern =
      /<!--\s*LOOP START[^>]*-->([\s\S]*?)<!--\s*LOOP END[^>]*-->/;

    const match = html.match(loopPattern);
    if (!match) return html;

    const rowTemplate = match[1];

    const rows = passengers
      .map((p) => {
        const values: Record<string, TemplateValue> = {
          PASSENGER_NAME: p.name,
          //! antes leía p.idDni, que nadie manda (los pasajeros traen ci): salía vacío
          ID_DNI: p.ci,
          SEAT: p.seat,
          DECK: p.deck,
          PRICE: typeof p.price === 'number' ? p.price.toFixed(2) : p.price,
        };

        return rowTemplate.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key: string) =>
          this.escapeHtml(values[key]),
        );
      })
      .join('');

    return html.replace(loopPattern, rows);
  }

  //! los valores vienen de datos que carga el cliente o el cajero (nombres de pasajeros y de
  //! facturación, direcciones): sin escapar, un nombre con HTML se metía en la página que renderiza
  //! puppeteer. Ahora todo valor se escapa y queda como texto
  private escapeHtml(value: TemplateValue): string {
    if (value === null || value === undefined) return '';

    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
