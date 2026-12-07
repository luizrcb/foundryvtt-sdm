import CarousingApp from './CarousingApp.mjs';
import CarousingConfig, { openCarousingConfig } from './CarousingConfig.mjs';

export function openCarousing() {
  return CarousingApp.open();
}

export { CarousingApp, CarousingConfig, openCarousingConfig };
