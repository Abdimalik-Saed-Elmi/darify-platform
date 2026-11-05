/**
 * Generate a unique ID with a given prefix and validate its uniqueness
 * @param prefix The prefix to use for the ID
 * @param validateUnique Function to check if the generated ID is unique
 * @param length Length of the random digits (default: 8)
 * @param maxAttempts Maximum number of attempts to generate a unique ID (default: 10)
 * @returns A unique ID
 */
export async function generateUniqueId(
  prefix: string,
  validateUnique: (id: string) => Promise<boolean>,
  length: number = 8,
  maxAttempts: number = 10
): Promise<string> {
  let attempts = 0;
  
  while (attempts < maxAttempts) {
    // Generate random digits
    const randomDigits = Array.from(
      { length },
      () => Math.floor(Math.random() * 10)
    ).join('');
    
    // Create the ID with prefix
    const id = `${prefix}${randomDigits}`;
    
    // Check if the ID is unique
    if (await validateUnique(id)) {
      return id;
    }
    
    attempts++;
  }
  
  throw new Error(`Failed to generate unique ID after ${maxAttempts} attempts`);
}