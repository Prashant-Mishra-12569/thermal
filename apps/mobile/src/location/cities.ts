import { latLngToCell } from 'h3-js'
import { AREA_RES } from './cell'

/** City centres for looking around without sharing a location. */
const CITIES = [
  ['Mumbai', 19.076, 72.8777],
  ['Delhi', 28.6139, 77.209],
  ['Bengaluru', 12.9716, 77.5946],
  ['Hyderabad', 17.385, 78.4867],
  ['Pune', 18.5204, 73.8567],
  ['Kolkata', 22.5726, 88.3639],
  ['Chennai', 13.0827, 80.2707],
  ['Goa', 15.4909, 73.8278],
  ['Singapore', 1.3521, 103.8198],
  ['Dubai', 25.2048, 55.2708],
  ['Hong Kong', 22.3193, 114.1694],
  ['Tokyo', 35.6762, 139.6503],
  ['Seoul', 37.5665, 126.978],
  ['London', 51.5074, -0.1278],
  ['Berlin', 52.52, 13.405],
  ['Lisbon', 38.7223, -9.1393],
  ['Lagos', 6.5244, 3.3792],
  ['New York', 40.7128, -74.006],
  ['San Francisco', 37.7749, -122.4194],
  ['São Paulo', -23.5558, -46.6396],
] as const

export const cities = CITIES.map(([name, lat, lng]) => ({ name, cell: latLngToCell(lat, lng, AREA_RES) }))
