# EPOS-linked menu editor: concept prototype

A clickable concept for a menu editor fed from a client's EPOS. All data is
made up. It doesn't connect to any EPOS, CMS or client system.

Open `menu-editor.html` in a browser (double-click it). It needs no server
and saves only to that browser. **Reset demo** puts the sample data back.

## The idea

- **The EPOS is the master.** Product names, sizes, prices per outlet and
  stock come from the supplier (Kappture, for stadiums) and are synced into
  our own product table every few minutes.
- **Calories etc. come from a product library on our side.** Most EPOS
  systems don't hold them, and UK calorie labelling requires them.
- **The content team builds the template**: a menu board with product boxes.
- **The client fills the boxes**: type "coke", pick the product, and price,
  size and calories fill in. Boxes store the product's ID, not its values, so
  EPOS changes reach every menu at the next sync.
- **Any field can be switched to Manual override.** If the EPOS later changes
  under an override, the editor flags it and asks to keep the override or go
  back to the EPOS value.
- **Getting it to screens**: render the board and send it to the CMS as
  content (scheduling stays in the CMS), or an HTML5 overlay reads the data.

## A two-minute demo

1. **Menu editor**: click the empty box, type `pie`, pick one. Switch its
   price to Manual override and type a different price.
2. **EPOS (mock)**: press "Soft drinks up 10p" and "Steak Pie sells out at
   Kiosk 4", then **Sync now**.
3. **Menu editor**: the drinks prices have moved, Steak Pie shows sold out,
   and the overridden box is flagged.
4. **Preview**: switch outlet (the bar is 20p dearer), try the sold-out
   options and Full screen.
