/** Uses the browser's device geolocation and OpenStreetMap reverse geocoding to return a real street/city address. */
export async function detectDeviceAddress(): Promise<{ address: string; lat: number; lng: number }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Location detection isn’t supported in this browser.')
  }

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        reject(new Error('Location permission was denied. Allow location access or type your city/country.'))
      } else {
        reject(new Error('Could not detect your device location. Try typing your city and country.'))
      }
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 })
  })

  const { latitude: lat, longitude: lng } = pos.coords
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`,
      { headers: { Accept: 'application/json' } },
    )
    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string
        address?: {
          house_number?: string
          road?: string
          city?: string
          town?: string
          village?: string
          state?: string
          country?: string
        }
      }
      const a = data.address
      if (a) {
        const street = [a.house_number, a.road].filter(Boolean).join(' ')
        const city = a.city || a.town || a.village
        const formatted = [street, city, a.state, a.country].filter(Boolean).join(', ')
        if (formatted) return { address: formatted, lat, lng }
      }
      if (data.display_name) {
        return { address: data.display_name.split(',').slice(0, 4).join(',').trim(), lat, lng }
      }
    }
  } catch {
    // Fall through to coordinate string if reverse geocoding is busy
  }

  return { address: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng }
}
