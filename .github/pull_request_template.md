## Issue enlazado

Issue: #<!-- número del issue -->

<!-- En PRs a develop, no uses Closes: solo cierra en la rama por defecto (main). Los Closes van en el PR de release de develop a main, uno por issue incluido. -->

## Qué cambia

<!-- Resumen breve de los cambios y de su motivo. -->

## Checklist

- [ ] El issue está enlazado arriba (`Issue: #<n>`).
- [ ] `make tests` pasa.
- [ ] `make audit` pasa.
- [ ] No hay secretos ni ficheros `.env` en el cambio.
- [ ] La rama se creó desde el issue con el formato `feature/<n>-<slug>` o `hotfix/<n>-<slug>`.
