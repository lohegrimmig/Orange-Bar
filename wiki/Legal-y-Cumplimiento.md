🌐 [Deutsch](Recht-und-Compliance) · [English](Legal-and-Compliance) · **Español**

> ⚠️ **No es asesoramiento jurídico.** Los autores del proyecto no responden de que sea completo o correcto. Quien opera una instancia es responsable de ella. Busca asesoramiento antes de ponerla en producción.

## Aviso legal y privacidad

Quien opera Orange-Bar públicamente es prestador de servicios, en cualquier modo de wallet. Define las variables `ORANGE_LEGAL_*` ([Configuración](Configuracion#textos-legales)). Las páginas están en `/legal/impressum`, `/legal/datenschutz` y `/legal/agb`.

Los textos incluidos son **plantillas no vinculantes** en alemán. Adáptalos a tu tratamiento de datos real. Detalles: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md) (en alemán)

## MiCA (custodia de criptoactivos)

- **Non-Custodial (estándar):** según la documentación del proyecto, la wallet del usuario no implica custodia CASP.
- **Custodial** para usuarios de la UE con saldo real: por lo general, **autorización CASP** más obligaciones de prevención del blanqueo de capitales.
- **Estaciones de agente** para terceros que ingresan en direcciones controladas por el servidor: revisa el riesgo CASP.

Detalles: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md) (en alemán)

## CE y Cyber Resilience Act

Te afecta si ofreces comercialmente en la UE una **app distribuida** (p. ej., en la App Store) que incorpora Orange-Bar. Según la documentación del proyecto, un juego puramente web se considera un servicio, no un producto.

| Desde | Obligación |
|---|---|
| 11.09.2026 | notificar vulnerabilidades e incidentes graves |
| 11.12.2027 | marcado CE |

La obligación recae en ti como fabricante de tu app. Guía y lista de comprobación: [docs/CE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CE.md) (en alemán)
