# How seals are named and numbered

*This is a proposal, and easy to change: nothing public depends on it yet.*

## Species

Names come from the Salish Sea [animals register](https://github.com/salish-sea/animals): harbour seal, *Phoca vitulina*, `SSA:0000904`. The spelling "harbour" is the register's.

## Each seal

| | Example | Who gives it | Can it change? |
| --- | --- | --- | --- |
| Identifier | `HS-XPKW3` | Seal Spotter, when the seal is added | Never, and it is never reused |
| Name | Oily tear | Whoever adds the seal, from a marking people remember | Yes |
| Catalog code | `SB-008` | The catalog's curators | Yes |
| Register id | `SSA:nnnnnnn` | The animals register, once it lists the seal | Never |

The identifier means nothing on purpose. A code that carries a place or a coat colour becomes wrong when the seal turns up elsewhere or was described badly. It has five characters and leaves out ones that are easily confused, such as 0 and O.

Existing SB numbers and names carry over unchanged. New names must be unique.

## Between the species and the seal

The register has not settled a rank for populations or stocks of seals, so Seal Spotter does not store one. The proposal is:

    species       Phoca vitulina
      population  only once the register defines it, for example NOAA's inland Washington stocks
        individual

Where a seal is usually seen is a fact about its sightings, not its place in the taxonomy. A seal seen at Shilshole may haul out in another basin next year. Regional counts should therefore come from sightings.

## Getting seals into the register

The register takes individuals wherever a source identifies them. Once the catalog's open questions are settled, its seals can be proposed there in one batch, and each `SSA:` id stored in `register_id`.
