export type Gender = 'Female' | 'Male' | 'Prefer not to say' | 'Other'
export type WorkoutCategory = 'Gym' | 'Walking' | 'Running' | 'Yoga' | 'Home workout' | 'Cycling' | 'Other'
export type FoodCategory = 'Healthy food' | 'Home-prepared food' | 'Junk food' | 'Beverages'
export type MealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack'
export type WorkoutEntry = {
  didWorkout: boolean
  category?: WorkoutCategory
  durationMinutes?: number
  note?: string
}
export type FoodEntry = {
  id: string
  date: string
  name: string
  category: FoodCategory
  // Retained only to round-trip older saved entries; new entries omit these.
  mealType?: MealType
  note?: string
  time?: string
}
export type PeriodEntry = {
  id: string
  startDate: string
  endDate: string | null
  symptoms: string[]
  note: string
}

export const workoutCategories: WorkoutCategory[] = [
  'Gym', 'Walking', 'Running', 'Yoga', 'Home workout', 'Cycling', 'Other',
]
export const foodCategories: FoodCategory[] = [
  'Healthy food', 'Home-prepared food', 'Junk food', 'Beverages',
]
export const mealTypes: MealType[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack']
