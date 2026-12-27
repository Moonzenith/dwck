# Popover menu

**Tag:** `pop-over-menu`

A small menu that another element opens. Each child is a menu item.

```html
<button id="menu-button">Menu</button>
<pop-over-menu
  for="menu-button"
  on="click"
>
  <button>Item 1</button>
  <button>Item 2</button>
</pop-over-menu>
```

| Attribute | Meaning                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| `for`     | The `id` of the element that opens the menu. That element must already be in the page.                       |
| `on`      | `click` opens and closes the menu. `mouseover` opens it, and it closes when the pointer leaves that element. |

From JavaScript, `toggle()` opens or closes the menu.
