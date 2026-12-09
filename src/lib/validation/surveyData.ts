/**
 * Coordinate & survey data validation with Zod.
 * Coordinates are range-checked against their explicitly declared projected
 * CRS through the shared CRS authority, never against a remembered country.
 *
 * CRITICAL INVARIANT: Levelling closure tolerance is 10√K mm (RDM 1.1, Table 5.1, 2025).
 * 12√K is WRONG and must never appear in computation modules.
 */
import { z } from 'zod'
import {
  projectedCoordinateShape,
  refineProjectedCoordinate,
} from './projectedCoordinate'

export const CoordinateSchema = z.object({
  point_id: z.string().max(50),
  ...projectedCoordinateShape,
  elevation: z.number().min(-100).max(6000).optional(),
}).superRefine((value, ctx) => {
  refineProjectedCoordinate(value, ctx)
})

export const CreateProjectSchema = z.object({
  name: z.string().min(3).max(200).trim(),
  survey_type: z.enum([
    'cadastral_subdivision', 'cadastral_amalgamation', 'cadastral_resurvey', 'cadastral_mutation',
    'engineering_road', 'engineering_bridge', 'engineering_dam', 'engineering_pipeline',
    'engineering_railway', 'engineering_building', 'engineering_tunnel',
    'topographic', 'geodetic', 'mining', 'hydrographic', 'drone_uav', 'deformation_monitoring',
  ]),
  county: z.string().max(100).trim().optional(),
  description: z.string().max(2000).trim().optional(),
})

export const LevellingObservationSchema = z.object({
  benchmark_id: z.string().max(50),
  rl: z.number(),
  distance_km: z.number().positive(),
})

export function validateCoordinates(data: unknown) {
  return CoordinateSchema.safeParse(data)
}
